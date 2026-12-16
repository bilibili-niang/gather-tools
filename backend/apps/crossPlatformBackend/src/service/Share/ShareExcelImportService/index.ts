/**
 * Share Excel 导入 Service
 *
 * 管理端上传 xlsx 资源清单 → 表头识别（URL 列泛化：凡列头含「网盘/链接」均视为 URL 列）
 * → 代码规则洗净（URL 提取/占位文本剔除/断头修复/平台识别/urlHash 去重/状态与分类映射）
 * → 分片 bulkCreate 入 share 表。
 * 需求：.docs/09-28/Excel导入资源功能需求.md
 *
 * 洗净规则参考影巢 hdhive 导入先例（.temp/xlsx-share-import/readme.md）：
 * magnet/ed2k 放行、对库去重 paranoid:false、icestone 归属、sourceType='import'。
 * AI 识别部分（资源→条目挂边）不在本服务内，由识别批次另行处理。
 *
 * 2026-09-28 首版：预览（同步）+ 导入（异步 SequentialItemJob，WS 进度 share:excel-import:{jobId}:*）
 */

import { randomUUID } from 'node:crypto'
import { Op } from 'sequelize'
import ExcelJS from 'exceljs'
import _seq from '@/config/db'
import { BusinessError } from '@behind/utils'
import Share from '@/schema/share/Share'
import User from '@/schema/user'
import { detectPlatform, SHARE_STATUS, LINK_STATUS } from '@/config/shareEnums'
import { getUrlHash } from '@/service/PanCrawl/search/panLinkExtractor'
import { info as logInfo, error as logError } from '@/config/log4j'
import { createShareExcelImportEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState, type JobOwner } from '../shared/SequentialItemJob'

/** 洗净后可入库的一条记录（一行 Excel 的一个 URL 单元格 = 一条） */
export interface ExcelImportRecord {
  sheet: string
  row: number
  title: string
  url: string
  platform: string
  urlHash: string
  /** 运营状态：有效=0 上架 / 失效=1 下架 */
  status: number
  /** 链接状态：有效→未检测(0) 交给验活任务；失效→2 站长已判失效 */
  linkStatus: number
  extractCode: string | null
  searchQuery: string | null
}

export interface ExcelImportSkipped {
  /** 占位文本（暂无，用百度 / 更新中） */
  placeholder: number
  /** 空单元格 */
  empty: number
  /** 提取不出有效 URL 且非占位 */
  invalidUrl: number
  /** 同文件内 urlHash 重复 */
  fileDup: number
  /** 库内已存在（含软删行） */
  dbExists: number
}

export interface ExcelImportPreview {
  sheetCount: number
  totalRows: number
  parsed: number
  skipped: ExcelImportSkipped
  byPlatform: Record<string, number>
  bySheet: Record<string, number>
  byStatus: Record<string, number>
  samples: Array<Pick<ExcelImportRecord, 'sheet' | 'row' | 'title' | 'url' | 'platform' | 'status' | 'linkStatus'>>
}

interface ExcelImportJobState extends JobState {
  inserted: number
  duplicated: number
  errors: number
  byPlatform: Record<string, number>
}

/** 表头列映射结果 */
interface ColumnMap {
  titleIdx: number
  urlIdxs: number[]
  statusIdx: number
  filmTypeIdx: number
  updateStatusIdx: number
}

const CHUNK_SIZE = 200
const DB_HASH_CHUNK = 1000
const _MAX_FILE_BYTES = 10 * 1024 * 1024
const SAMPLE_LIMIT = 20
/** icestone 归属（与影巢导入先例一致） */
const OWNER_USER_NAME = 'icestone'
const SOURCE_TAG = 'excel'

const URL_RE = /(https?:\/\/[^\s"'<>）】、，,]+|magnet:\?[^\s"'<>]+|ed2k:\/\/[^\s"'<>]+)/i
const PLACEHOLDER_RE = /暂无|更新中|无链接|待更新|待补/
/** 站长手滑形态：首字母 h 丢失的 https（ttps://…），仅此一种确定性自动修复 */
const BROKEN_HTTPS_RE = /^\s*ttps:\/\//i
const EXTRACT_CODE_RE = /(?:提取码|访问码|取件码|密码)[::\s]*([0-9a-zA-Z]{4})/i

/** exceljs 单元格值 → 纯文本（hyperlink/richText/formula 展开为显示文本） */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    const v = value as Record<string, any>
    if (v.hyperlink) return String(v.text ?? v.hyperlink ?? '').trim()
    if (Array.isArray(v.richText)) return v.richText.map(r => String(r?.text ?? '')).join('').trim()
    if (v.result !== null && v.result !== undefined) return String(v.result).trim()
    if (v.text) return String(v.text).trim()
  }
  return ''
}

/** 从单元格原文提取提取码（显式标注才提取，避免误截 URL 片段） */
function extractCodeFromText(text: string): string | null {
  const m = text.match(EXTRACT_CODE_RE)
  if (m) return m[1]
  const q = text.match(/[?&](?:pwd|code)=([0-9a-zA-Z]{4})/i)
  return q ? q[1] : null
}

/** 状态列 → 运营状态 + 链接状态（需求 §6.3.5） */
function mapStatus(raw: string): { status: number; linkStatus: number } {
  if (raw.includes('失效')) return { status: SHARE_STATUS.OFFLINE, linkStatus: LINK_STATUS.INVALID }
  return { status: SHARE_STATUS.ONLINE, linkStatus: LINK_STATUS.UNCHECKED }
}

/** 表头 → 列映射（「识别 URL 列」的通用化实现，需求 §6.3.1） */
function mapColumns(headerCells: string[]): ColumnMap {
  const findIdx = (pred: (h: string) => boolean) => headerCells.findIndex(pred)
  const titleIdx = findIdx(h => h.includes('名称') || h.includes('标题'))
  const urlIdxs: number[] = []
  headerCells.forEach((h, i) => {
    if ((h.includes('网盘') || h.includes('链接')) && !urlIdxs.includes(i)) urlIdxs.push(i)
  })
  // 「状态」必须排除「更新状态」列（电视剧表两列并存）
  const statusIdx = findIdx(h => h.includes('状态') && !h.includes('更新'))
  const updateStatusIdx = findIdx(h => h.includes('更新'))
  const filmTypeIdx = findIdx(h => h.includes('类型'))
  if (titleIdx < 0 || urlIdxs.length === 0) {
    throw new BusinessError(`未识别到名称列或网盘链接列，请检查表头：${headerCells.filter(Boolean).join(' / ')}`, 400)
  }
  // （excel「分类」列不再映射列位——2026-09-29 分类体系退役，分类名在行处理时按表头动态读取留痕）
  return { titleIdx, urlIdxs, statusIdx, filmTypeIdx, updateStatusIdx }
}

export default class ShareExcelImportService extends SequentialItemJob<ExcelImportJobState> {
  protected readonly logTag = '[ShareExcelImport]'
  protected readonly eventKey = createShareExcelImportEventKey
  /** 纯库写无风控节奏，条目零间隔 */
  protected readonly intervalMs = 0

  // ---------------------------------------------------------------- 解析与洗净

  /** 解析 workbook 全部 sheet → 洗净记录 + 跳过统计（不查库） */
  private async parseWorkbook(buffer: Buffer): Promise<{
    records: ExcelImportRecord[]
    skipped: ExcelImportSkipped
    totalRows: number
    sheetCount: number
    bySheet: Record<string, number>
  }> {
    const workbook = new ExcelJS.Workbook()
    try {
      await workbook.xlsx.load(buffer as unknown as ExcelJS.Buffer)
    } catch (e: unknown) {
      throw new BusinessError('文件解析失败，请确认是有效的 .xlsx 文件', 400)
    }

    const records: ExcelImportRecord[] = []
    const skipped: ExcelImportSkipped = { placeholder: 0, empty: 0, invalidUrl: 0, fileDup: 0, dbExists: 0 }
    const bySheet: Record<string, number> = {}
    let totalRows = 0

    for (const ws of workbook.worksheets) {
      const headerRow = ws.getRow(1)
      const headerCells: string[] = []
      headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        headerCells[colNumber - 1] = cellText(cell.value)
      })
      let colMap: ColumnMap
      try {
        colMap = mapColumns(headerCells)
      } catch (e: unknown) {
        // 空 sheet（无表头）静默跳过；有表头但缺关键列才报错
        if (headerCells.some(Boolean)) throw e
        continue
      }
      // excel「分类」列：不再落 categoryId（分类体系退役），仅留痕进 searchQuery 元数据尾
      const categoryNameIdx = headerCells.findIndex(h => h.includes('分类'))

      const seenHashes = new Set<string>()
      const rowCount = Math.max(ws.actualRowCount, 1)
      for (let r = 2; r <= rowCount; r++) {
        const row = ws.getRow(r)
        const cells: string[] = []
        row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          cells[colNumber - 1] = cellText(cell.value)
        })
        const title = (cells[colMap.titleIdx] ?? '').trim()
        const filmType = (cells[colMap.filmTypeIdx] ?? '').trim()
        const updateStatus = (cells[colMap.updateStatusIdx] ?? '').trim()
        const categoryName = categoryNameIdx >= 0 ? (cells[categoryNameIdx] ?? '').trim() : ''
        const statusRaw = colMap.statusIdx >= 0 ? (cells[colMap.statusIdx] ?? '').trim() : ''
        const rowHasContent = cells.some(Boolean)
        if (!rowHasContent) continue
        totalRows++

        let rowUrlCount = 0
        for (const urlIdx of colMap.urlIdxs) {
          const raw = cells[urlIdx] ?? ''
          if (!raw) {
            skipped.empty++
            continue
          }
          // 确定性修复：ttps:// → https://（站长手滑掉 h，需求 §6.3.3）
          const fixed = raw.replace(BROKEN_HTTPS_RE, 'https://')
          const m = fixed.match(URL_RE)
          if (!m) {
            if (PLACEHOLDER_RE.test(raw)) skipped.placeholder++
            else skipped.invalidUrl++
            continue
          }
          const url = m[1].replace(/[,，、）】]+$/, '')
          const urlHash = getUrlHash(url)
          if (seenHashes.has(urlHash)) {
            skipped.fileDup++
            continue
          }
          seenHashes.add(urlHash)

          const { status, linkStatus } = mapStatus(statusRaw)
          // 元数据留存：影片类型/更新状态/excel 分类名放行尾（#excel 标记 + sheet/行号可溯源），避免污染搜索首 token（影巢先例同位）
          const metaParts = [filmType, updateStatus, categoryName].filter(Boolean)
          const searchQuery = `#excel#${ws.name}#r${r}${metaParts.length ? ' | ' + metaParts.join(' | ') : ''}`

          records.push({
            sheet: ws.name,
            row: r,
            title: title || '(未命名)',
            url,
            platform: detectPlatform(url),
            urlHash,
            status,
            linkStatus,
            extractCode: extractCodeFromText(raw),
            searchQuery
          })
          bySheet[ws.name] = (bySheet[ws.name] ?? 0) + 1
          rowUrlCount++
        }
        if (rowUrlCount === 0 && !title) {
          // 整行无名称也无 URL，不计入 totalRows 之外的情况已由 rowHasContent 拦截
        }
      }
    }

    return { records, skipped, totalRows, sheetCount: workbook.worksheets.length, bySheet }
  }

  /** 对库查重（paranoid:false 含软删行——软删行仍占 uk_share_urlHash，影巢先例坑 4） */
  private async findExistingHashes(hashes: string[]): Promise<Set<string>> {
    const existing = new Set<string>()
    for (let i = 0; i < hashes.length; i += DB_HASH_CHUNK) {
      const chunk = hashes.slice(i, i + DB_HASH_CHUNK)
      const rows: Array<{ urlHash: string }> = await Share.findAll({
        attributes: ['urlHash'],
        where: { urlHash: { [Op.in]: chunk } },
        paranoid: false
      })
      for (const row of rows) existing.add(row.urlHash)
    }
    return existing
  }

  // ---------------------------------------------------------------- 预览

  /** 同步预览：解析 + 洗净 + 库内查重 + 统计（不写库） */
  async preview(buffer: Buffer): Promise<ExcelImportPreview> {
    const { records, skipped, totalRows, sheetCount, bySheet } = await this.parseWorkbook(buffer)
    if (!records.length) {
      return {
        sheetCount, totalRows, parsed: 0, skipped,
        byPlatform: {}, bySheet, byStatus: {}, samples: []
      }
    }
    const existing = await this.findExistingHashes(records.map(r => r.urlHash))
    const fresh = records.filter(r => !existing.has(r.urlHash))
    skipped.dbExists = records.length - fresh.length

    const byPlatform: Record<string, number> = {}
    const byStatus: Record<string, number> = {}
    for (const r of fresh) {
      byPlatform[r.platform] = (byPlatform[r.platform] ?? 0) + 1
      const key = r.status === SHARE_STATUS.ONLINE ? '有效' : '失效'
      byStatus[key] = (byStatus[key] ?? 0) + 1
    }

    return {
      sheetCount,
      totalRows,
      parsed: fresh.length,
      skipped,
      byPlatform,
      bySheet,
      byStatus,
      samples: fresh.slice(0, SAMPLE_LIMIT).map(({ sheet, row, title, url, platform, status, linkStatus }) => ({
        sheet, row, title, url, platform, status, linkStatus
      }))
    }
  }

  // ---------------------------------------------------------------- 异步导入

  /**
   * 启动导入任务：解析 → 洗净 → 库内查重（预览与导入之间库可能变化，导入前重查）
   * → startLocked 后台分片写入。空任务返回 jobId=''（前端直接提示，无 WS 事件）。
   */
  async startImport(buffer: Buffer, owner?: JobOwner): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning() as JobStart

    const { records, skipped } = await this.parseWorkbook(buffer)
    if (!records.length) return { jobId: '', total: 0, reused: false }

    const existing = await this.findExistingHashes(records.map(r => r.urlHash))
    const fresh = records.filter(r => !existing.has(r.urlHash))
    skipped.dbExists = records.length - fresh.length
    if (!fresh.length) return { jobId: '', total: 0, reused: false }

    const ownerUser = await this.resolveOwnerId()
    const job = this.startLocked(fresh.length, owner ?? { userId: ownerUser, type: 'excel-import', label: 'Excel 导入' })
    logInfo(`${this.logTag} 任务启动 jobId=${job.jobId} 共 ${fresh.length} 条（另有库内已存在 ${skipped.dbExists}）`)
    this.guard(job, () => this.runJob(job, fresh, ownerUser))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /** 归属用户 icestone（不存在即导入失败——Share.userId 非空列，禁止兜底其他用户伪造归属） */
  private async resolveOwnerId(): Promise<string> {
    const user = await User.findOne({ where: { userName: OWNER_USER_NAME }, attributes: ['id'], raw: true })
    if (!user?.id) {
      throw new BusinessError(`归属用户 ${OWNER_USER_NAME} 不存在，无法确定导入资源归属（请先创建该账号）`, 400)
    }
    return user.id
  }

  private async runJob(job: ExcelImportJobState, records: ExcelImportRecord[], ownerId: string): Promise<void> {
    for (let i = 0; i < records.length; i += CHUNK_SIZE) {
      const chunk = records.slice(i, i + CHUNK_SIZE)
      const rows = chunk.map(r => ({
        id: randomUUID().replace(/-/g, ''),
        userId: ownerId,
        title: r.title,
        url: r.url,
        urlHash: r.urlHash,
        platform: r.platform,
        extractCode: r.extractCode,
        status: r.status,
        linkStatus: r.linkStatus,
        viewCount: 0,
        sourceType: 'import',
        source: SOURCE_TAG,
        searchQuery: r.searchQuery,
        // Excel 入库即影片信息原貌（用户要求：影片信息先用 Excel 的，不强走 TMDB）——
        // 刮削标识落 unmatched，后续富化/匹配链路经 metaMatchStatusOf 同步翻状态
        metaMatchStatus: 'unmatched'
      }))
      try {
        // ignoreDuplicates：INSERT IGNORE 兜底并发/预览间隙的撞键（主查重已在前）
        const created: unknown[] = await Share.bulkCreate(rows, { ignoreDuplicates: true })
        const inserted = Array.isArray(created) ? created.length : rows.length
        job.inserted += inserted
        job.duplicated += rows.length - inserted
        for (const r of chunk) {
          job.byPlatform[r.platform] = (job.byPlatform[r.platform] ?? 0) + 1
        }
        logInfo(`${this.logTag} [${Math.min(i + CHUNK_SIZE, records.length)}/${records.length}] 片段插入 ${inserted}（重复 ${rows.length - inserted}）`)
      } catch (err: unknown) {
        job.errors += rows.length
        logError(`${this.logTag} 片段写入失败（${rows.length} 条）: ${(err as Error)?.message}`)
      }

      job.done = Math.min(i + CHUNK_SIZE, records.length)
      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        title: chunk[chunk.length - 1]?.title ?? '',
        inserted: job.inserted,
        duplicated: job.duplicated,
        errors: job.errors
      })
    }

    await this.publishFinished(
      job,
      `导入完成: 新增 ${job.inserted} / 重复 ${job.duplicated} / 失败 ${job.errors}，共 ${job.total}`
    )
  }

  protected initState(total: number): Omit<ExcelImportJobState, 'jobId' | 'status'> {
    return { total, done: 0, inserted: 0, duplicated: 0, errors: 0, byPlatform: {} }
  }

  protected finishedPayload(state: ExcelImportJobState): Record<string, unknown> {
    return {
      total: state.total,
      inserted: state.inserted,
      duplicated: state.duplicated,
      errors: state.errors,
      byPlatform: state.byPlatform
    }
  }

  protected finishedMessage(state: ExcelImportJobState) {
    const summary = `新增 ${state.inserted} / 重复 ${state.duplicated} / 失败 ${state.errors}，共 ${state.total} 条`
    if (state.errorMessage) {
      return { level: 'error' as const, title: 'Excel 导入任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.errors > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: `Excel 导入完成`, content: summary }
  }
}

export const shareExcelImportService = new ShareExcelImportService()

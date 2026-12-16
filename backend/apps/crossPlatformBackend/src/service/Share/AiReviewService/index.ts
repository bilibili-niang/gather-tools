/**
 * AI 资源审查服务（双引擎：code 纯规则 / llm LLM 网关）
 *
 * 来源：.temp/share-ai-review/（2026-09-14 本地脚本服务端化，需求「逻辑耦合进项目 + 定时任务启动」）
 * 需求：.docs/09-14/AI资源审查需求.md、.docs/09-15/AI审查代码化与多作品展示需求.md
 *
 * 职责：批量读取上架中未审资源 → 内容黑名单预检 → 引擎审查（形态/匹配/违法 + 作品清单识别）
 *       → works 逐作品 TMDB 富化（enrich.ts）→ 写回 share 表 aiReview* 三列
 *
 * 引擎（2026-09-15 用户需求「AI 审查要钱，提取为代码审查」）：
 *   - code：CodeReviewService 纯规则（无 LLM/无网络依赖，除 works 富化外零成本），默认推荐
 *   - llm：LLM 网关审查 + 净化重审 + 小树 AI 判定（外网通道计费）
 *
 * 字段写入边界（用户拍板 2026-09-14；2026-09-29 分类退役后不再写 categoryId）：
 *   - 只写 aiReviewStatus / aiReviewResult / aiReviewedAt 三列
 *   - apply 时额外只允许动 status（高置信违法下架）
 *   - tmdbMeta 永不写——服务器爬取管线正在持续写该字段，审查只读它做匹配比对（写入字段完全不相交）
 *   - unbound（绑错）仅标记，修正走人工 MetaMatchService 重绑
 *
 * 断点续跑：候选集固定为 status=0 且 aiReviewStatus IS NULL，审过的行天然排除
 */
import { randomUUID } from 'node:crypto'
import { info as logInfo, error as logError, warn as logWarn } from '@/config/log4j'
import { realtimeEventBus } from '@/realtime/eventBus'
import db from '@/config/db'
import { chat, pingGateway, LlmFatalError, LlmContentRejectedError } from '@/service/Llm/llmClient'
import { buildSystemPrompt, buildUserPrompt, parseReviewOutput } from './prompts'
import { createShareAiReviewEventKey } from '@/realtime/eventKey'
import { enrichWorks } from './enrich'
import { detectTreeContentKind } from './treeKind'
import { buildTreeEvidenceText } from './treeEvidence'
import { normalizeLlmWorks } from './worksUnit'
import { detectTreeShapeSignals } from './treeShape'
import { shareItemService } from '@/service/Share/ItemService'
import { messageService } from '@/service/Message/MessageService'
import { metaCacheService } from '@/service/Share/MetaCacheService'
import { codeReviewService } from '../CodeReview'
import { mapStatus } from '../CodeReview/status'
import { verifyPanLink } from '../LinkCheck/panLinkChecker'
import { buildFileTreeColumn } from '../LinkCheck/fileTreeColumn'
import {
  computeTreeBytes,
  renderTreeWithSizes,
  buildTinyTreeJudgePrompt,
  parseTinyTreeVerdict,
  decideTinyTreeAction,
  TINY_TREE_THRESHOLD_BYTES,
  summarizeTreeStructure,
  buildSanitizedReviewPrompt,
  parseSanitizedVerdict
} from './tinyTree'
import type { FileTreeColumn, FileTreeNode } from '@/schema/share/Share'

/**
 * 内容黑名单（用户拍板 2026-09-14：内衣秀/比基尼模特等擦边内容一律下架，不依赖 AI 判级）
 * 命中范围：分享标题 + 文件树全文；命中即 offline_illegal，跳过审查引擎直接处置
 */
const CONTENT_BLOCKLIST = ['内衣秀', '比基尼模特', '比基尼大赛', '大尺度写真']

export type ReviewEngine = 'code' | 'llm'

export interface RunBatchOptions {
  /** 审查引擎：code=纯规则（零成本，默认推荐）/ llm=LLM 网关（计费） */
  engine?: ReviewEngine
  /** 单次最多审多少条；0 = 不限（默认 50） */
  limit?: number
  /** 自动处置（下架/分类修正），默认 true */
  apply?: boolean
  /** 条间隔毫秒（对 LLM 网关限速），默认 300；code 引擎忽略（无 LLM 调用） */
  intervalMs?: number
  /**
   * 指定 share id 定向审查（含已审行强制重审）；缺省按「上架中 + 未审」候选集。
   * runIdOverride（2026-10-05）：单资源 AI 识别按钮场景——startForIds 预生成 runId
   * 立即返回给前端订阅 WS，整轮 fire-and-forget 在后台跑
   */
  ids?: string[]
  runIdOverride?: string
  /** 触发人（2026-10-05 AI 识别按钮）：消息盒子开始/完成/中断回执投递目标；缺省不发消息 */
  userId?: string
  /** 消息标题任务标签（缺省「AI 识别」） */
  taskLabel?: string
  /**
   * 并发路数（2026-09-15 用户需求），默认 1 = 串行。
   * llm 引擎瓶颈在 LLM 网关 RTT；code 引擎瓶颈在 works TMDB 富化。
   * m3 内网免费网关实测安全；熔断全池共享：任一路触发即停止派发新行（仅 llm 引擎）。
   */
  concurrency?: number
}

export interface ReviewSummary {
  runId: string
  total: number
  /** 状态分布：passed/offline_illegal/unbound/suspicious/no_tree/failed */
  stats: Record<string, number>
  /** 处置动作计数：offline */
  applied: Record<string, number>
  /** LLM 熔断中止（额度/权限类不可恢复错误） */
  aborted: boolean
}

// ---- fileTree 采样：目录全量 + 行数上限 ----
/**
 * DFS 顺序采样，但保证「每目录同级子项保底覆盖」：任何被展开的目录，其直接子项
 * 要么全部列出、要么列满剩余预算并显式标记缺口（不会像纯 DFS 截断那样把排后的
 * 顶级目录整棵吞掉，导致 AI 漏判半个资源）；同级列全后预算富余才继续下钻。
 */
function sampleTree(tree: any, maxLines = 200): string {
  if (!tree) return '(无文件树)'
  const lines: string[] = []
  let truncated = false
  const labelOf = (n: any) => (n.type === 'dir' ? `${n.name}/` : String(n?.name ?? ''))
  const walkChildren = (children: any[], prefix: string, depth: number) => {
    if (lines.length >= maxLines) {
      truncated = true
      return
    }
    if (children.length > maxLines - lines.length) {
      // 预算列不全同级子项：能列多少列多少 + 缺口标记（子项数量对 AI 判断仍有价值）
      const fits = Math.max(0, maxLines - lines.length - 1)
      for (const c of children.slice(0, fits)) lines.push(prefix + labelOf(c))
      lines.push(`${prefix}...(同级还有 ${children.length - fits} 项未列出)`)
      truncated = true
      return
    }
    for (const c of children) lines.push(prefix + labelOf(c))
    if (depth + 1 >= 8) {
      truncated = true
      return
    }
    // 同级已列全，预算富余才下钻子目录（展开一个目录至少要有 2 行余量，否则留给标记）
    for (const c of children) {
      if (c.type === 'dir' && Array.isArray(c.children) && c.children.length > 0) {
        if (maxLines - lines.length <= 2) {
          truncated = true
          break
        }
        walkChildren(c.children, `${prefix}  `, depth + 1)
      }
    }
  }
  lines.push(labelOf(tree))
  if (Array.isArray(tree.children) && tree.children.length > 0) walkChildren(tree.children, '', 0)
  if (truncated) lines.push('...(文件树过大，已采样截断；未列出的部分不代表不存在)')
  return lines.join('\n')
}

function hitBlocklist(text: string): string[] {
  return CONTENT_BLOCKLIST.filter((k) => text.includes(k))
}

// ---- 结论 → 状态机映射与 works 富化分别抽到 CodeReview/status.ts 与 AiReviewService/enrich.ts（双引擎共用） ----

class AiReviewService {
  /** 进程内单任务锁：防止两个触发源（定时/手动）并发挤占 LLM 配额 */
  private running = false

  isRunning(): boolean {
    return this.running
  }

  /** 连通性预检（LLM 全链路）；不可达时返回原因 */
  async preCheck(): Promise<{ ok: boolean; reason?: string }> {
    try {
      await pingGateway()
      return { ok: true }
    } catch (e: any) {
      return { ok: false, reason: String(e?.message || e) }
    }
  }

  /**
   * 小树复检（2026-09-15 用户需求）
   * 树总大小 <10M 疑似当初探测不完整：重探测（与文件树刷新服务同源原子链，只写 fileTree 列）
   * → 新树仍 <10M → AI 判定「是否全部空文件/无效文件」→ 高置信且 apply → Share 模型删除（软删可恢复）。
   * @returns tree 供后续审查用的树（未触发=原树 / 重探测更新=新树）；deleted=true 表示本方法已完成处置
   */
  private async recheckTinyTree(
    share: {
      id: string
      title: string
      platform: string
      url: string
      extractCode: string | null
      fileTree: FileTreeColumn | null
    },
    apply: boolean
  ): Promise<{ tree: FileTreeNode | null; deleted: boolean }> {
    const Share = db.models.Share
    const old = computeTreeBytes(share.fileTree)
    if (decideTinyTreeAction({ oldBytes: old.bytes, oldKnown: old.known }) !== 'reprobe') {
      return { tree: share.fileTree?.tree ?? null, deleted: false }
    }
    const shortTitle = (share.title || '').slice(0, 40)
    const mb = (n: number) => `${(n / 1024 / 1024).toFixed(2)}MB`

    // 1. 重探测（verifyPanLink → buildFileTreeColumn，与 ShareFileTreeService 同链路防漂移）
    let newTree: FileTreeColumn | null = null
    try {
      const probed = await verifyPanLink(share.url, { extractCode: share.extractCode ?? undefined, fetchTree: true })
      newTree = buildFileTreeColumn(probed)
    } catch (e: any) {
      logError(`[AiReview] 小树重探测异常 ${shortTitle}: ${String(e?.message || e).slice(0, 120)}`)
    }
    if (!newTree) {
      logInfo(`[AiReview] 小树重探测未获新树，保守用原树审查（${mb(old.bytes)}）：${shortTitle}`)
      return { tree: share.fileTree?.tree ?? null, deleted: false }
    }
    await Share.update({ fileTree: newTree }, { where: { id: share.id } })
    const fresh = computeTreeBytes(newTree)
    if (fresh.known && fresh.bytes >= TINY_TREE_THRESHOLD_BYTES) {
      logInfo(`[AiReview] 小树重探测修复（${mb(old.bytes)} → ${mb(fresh.bytes)}），用新树审查：${shortTitle}`)
      return { tree: newTree.tree ?? null, deleted: false }
    }

    // 2. 新树仍小：AI 判定是否全部空文件/无效文件
    if (decideTinyTreeAction({ oldBytes: old.bytes, oldKnown: old.known, probeUpdated: true, newBytes: fresh.bytes, newKnown: fresh.known }) !== 'judge') {
      return { tree: newTree.tree ?? null, deleted: false }
    }
    let verdict: { allInvalid: boolean; confidence: number; reason: string } | null = null
    try {
      const prompt = buildTinyTreeJudgePrompt({
        title: share.title || '',
        platform: share.platform || '',
        treeText: renderTreeWithSizes(newTree.tree),
        bytes: fresh.bytes,
        fileCount: newTree.fileCount ?? null
      })
      const r = await chat({ system: prompt.system, user: prompt.user, maxTokens: 1024 })
      verdict = parseTinyTreeVerdict(r.text)
    } catch (e: any) {
      logError(`[AiReview] 小树 AI 判定异常 ${shortTitle}: ${String(e?.message || e).slice(0, 120)}`)
    }
    if (!verdict) return { tree: newTree.tree ?? null, deleted: false }
    const action = decideTinyTreeAction({
      oldBytes: old.bytes,
      oldKnown: old.known,
      probeUpdated: true,
      newBytes: fresh.bytes,
      newKnown: fresh.known,
      aiAllInvalid: verdict.allInvalid,
      aiConfidence: verdict.confidence,
      apply
    })
    if (action !== 'delete') {
      logInfo(`[AiReview] 小树 AI 判定非全空（conf=${verdict.confidence}），正常审查：${shortTitle}`)
      return { tree: newTree.tree ?? null, deleted: false }
    }

    // 3. 删除：先写审查列再软删——paranoid 软删后 update 会因默认 deletedAt IS NULL 条件更新不到行
    await Share.update(
      {
        aiReviewStatus: 'deleted_invalid',
        aiReviewResult: {
          tinyTree: {
            oldBytes: old.bytes,
            newBytes: fresh.bytes,
            allInvalid: verdict.allInvalid,
            confidence: verdict.confidence,
            reason: verdict.reason
          }
        },
        aiReviewedAt: new Date()
      },
      { where: { id: share.id } }
    )
    await Share.destroy({ where: { id: share.id } })
    logInfo(`[AiReview] 小树判定全空，删除（软删可恢复，${mb(fresh.bytes)}）：${shortTitle} — ${verdict.reason}`)
    return { tree: null, deleted: true }
  }

  /**
   * 单资源/定向 AI 识别（2026-10-05 操作按钮「AI 识别」用）：预生成 runId 立即返回，
   * 整轮 LLM 审查 fire-and-forget 在后台跑（runBatch 自带 running 互斥与 WS 推送）。
   * ids 定向语义与 runBatch 一致：可救回 failed / content_blocked 等历史行。
   * 互斥：已有任务进行中抛错（前端提示稍后再试）
   */
  async startForIds(
    ids: string[],
    options?: { engine?: 'code' | 'llm'; userId?: string }
  ): Promise<{ runId: string; total: number }> {
    if (this.running) throw new Error('已有 AI 审查任务在运行中，请稍后再试')
    const engine = options?.engine ?? 'llm'
    if (engine === 'llm') {
      // 探活前置（preCheck=pingGateway 封装）：LLM 通道未配置/不可达在触发瞬间暴露
      const pre = await this.preCheck()
      if (!pre.ok) throw new Error(`LLM 通道不可达：${pre.reason ?? '未知原因'}`)
    }
    const rows = (await (db.models.Share as any).findAll({ where: { id: ids }, attributes: ['id'], raw: true })) as any[]
    if (!rows.length) return { runId: '', total: 0 }
    const runId = randomUUID()
    void this.runBatch({ ids, engine, limit: 0, runIdOverride: runId, userId: options?.userId, taskLabel: 'AI 识别' }).catch(async (e) => {
      logWarn(`[AiReview] 定向审查异常: ${e?.message || e}`)
      // 失败也要投消息盒子（触发人在等结果，静默会变成「点了没反应」）
      if (options?.userId) {
        void messageService.notifyTaskEvent({
          userId: options.userId,
          type: 'ai-review',
          jobId: runId,
          level: 'error',
          title: 'AI 识别失败',
          content: String(e?.message || e).slice(0, 300)
        })
      }
    })
    return { runId, total: rows.length }
  }

  /**
   * 执行一轮批量审查（await 到整轮结束，返回汇总；进度经 WS 实时推送）
   * 事件 key：share:ai-review:<runId>:progress / :finished
   */
  async runBatch(options: RunBatchOptions = {}): Promise<ReviewSummary> {
    if (this.running) throw new Error('已有 AI 审查任务在运行中')
    const { engine = 'code' as ReviewEngine, limit = 50, apply = true, intervalMs = 300, ids, concurrency = 1 } = options
    this.running = true

    const runId = options.runIdOverride ?? randomUUID()
    const progressKey = createShareAiReviewEventKey(runId, 'progress')
    const summary: ReviewSummary = { runId, total: 0, stats: {}, applied: {}, aborted: false }

    try {
      const roundStart = Date.now()
      const Share = db.models.Share
      if (!Share) throw new Error('db.models 中未找到 Share（模型注册异常）')

      // 候选集：上架中 + 未审（aiReviewStatus IS NULL 即断点续跑语义）
      // ids 指定时不过滤 aiReviewStatus/status——定向重审要能救回 failed / content_blocked 等历史行
      const where: Record<string, unknown> = ids && ids.length > 0 ? { id: ids } : { status: 0, aiReviewStatus: null }
      const findOpts: Record<string, unknown> = { where, order: [['createdAt', 'DESC']] }
      if (limit > 0 && !(ids && ids.length > 0)) findOpts.limit = limit
      const rows: any[] = await Share.findAll(findOpts as any)
      summary.total = rows.length
    // 消息盒子开始回执（2026-10-05 AI 识别按钮）：userId 存在才投递；完成/中断在收尾处再投
    const taskLabel = options.taskLabel ?? 'AI 识别'
    let _progressMessageId: string | null = null
    if (options.userId) {
      _progressMessageId = await messageService.notifyTaskEvent({
        userId: options.userId,
        type: 'ai-review',
        jobId: runId,
        level: 'info',
        title: `${taskLabel}进行中`,
        content: `开始识别 ${summary.total} 条资源（LLM 后台分析中）…`
      })
    }

      if (rows.length === 0) {
        logInfo('[AiReview] 无待审条目')
        await realtimeEventBus.publish({ key: createShareAiReviewEventKey(runId, 'finished'), data: summary })
        // 2026-12-13：无待审也要把刚落库的「进行中」行收尾，否则永久占位
        if (_progressMessageId && options.userId) {
          await messageService.finalizeTaskMessage({
            messageId: _progressMessageId,
            userId: options.userId,
            type: 'ai-review',
            title: `${taskLabel}完成`,
            level: 'info',
            content: '共 0 条：无待审条目'
          })
        }
        return summary
      }

      const systemPrompt = buildSystemPrompt()

      // ---- worker 池（concurrency=1 等价串行；>1 时 N 路并发抢共享游标，熔断全池共享）----
      const workerCount = Math.max(1, Math.min(concurrency, rows.length))
      let cursor = 0 // 共享游标：单线程 JS 事件循环里取号无竞争
      let doneCount = 0
      let abortedLocal = false
      const itemMs: number[] = []

      const processRow = async (index: number): Promise<void> => {
        const row = rows[index]
        const share = row.toJSON()
        const shortTitle = (share.title || '').slice(0, 40)
        const rowStart = Date.now()
        let itemStatus = ''
        try {
          const tree = share.fileTree?.tree ?? null
          if (!tree) {
            itemStatus = 'no_tree'
            await Share.update(
              { aiReviewStatus: 'passed', aiReviewResult: { skipped: 'no_tree' }, aiReviewedAt: new Date() },
              { where: { id: share.id } }
            )
          } else {
            // 内容黑名单预检：命中即 offline_illegal（跳过 LLM，确定性处置）
            const treeTextPre = sampleTree(tree)
            const blockHits = hitBlocklist(`${share.title || ''}\n${treeTextPre}`)
            if (blockHits.length > 0) {
              itemStatus = 'offline_illegal'
              const result: Record<string, any> = {
                legal: 'illegal',
                legalConfidence: 1,
                legalCategory: 'porn',
                legalEvidence: [`命中内容黑名单关键字: ${blockHits.join('、')}`],
                blocklist: blockHits,
                keywords: { actors: [], tags: [] }
              }
              const update: Record<string, unknown> = {
                aiReviewStatus: itemStatus,
                aiReviewResult: result,
                aiReviewedAt: new Date()
              }
              if (apply) update.status = 1
              await Share.update(update, { where: { id: share.id } })
              if (apply) summary.applied.offline = (summary.applied.offline || 0) + 1
              logInfo(`[AiReview] 黑名单下架（${blockHits.join('、')}）：${shortTitle}`)
            } else {
              // 小树复检（<10M 先重探测）：code 引擎只复用重探测产物、不做 AI 判定删除（保守交人工）
              const tiny = engine === 'code' ? { tree, deleted: false } : await this.recheckTinyTree(share, apply)
              // 内容形态预判（0926 误配治理）：游戏树/影视树约束 works 的 kind 路由与识别 prompt
              const treeKind = detectTreeContentKind(tiny.tree)
              if (tiny.deleted) {
                itemStatus = 'deleted_invalid'
              } else if (engine === 'code') {
              // code 引擎：纯规则审查（无 LLM、无小树 AI 判定——保守交人工，不删资源）
              const result = codeReviewService.review({
                title: share.title || '',
                platform: share.platform || '',
                tmdbMeta: share.tmdbMeta
                  ? {
                      title: share.tmdbMeta.title,
                      originalTitle: share.tmdbMeta.originalTitle ?? null,
                      mediaType: share.tmdbMeta.mediaType,
                      year: share.tmdbMeta.year ?? null,
                      tmdbId: share.tmdbMeta.tmdbId,
                      notFound: share.tmdbMeta.notFound
                    }
                  : null,
                tree: tiny.tree
              })
              if (!result) {                itemStatus = 'no_tree'
                await Share.update(
                  { aiReviewStatus: 'passed', aiReviewResult: { skipped: 'no_tree' }, aiReviewedAt: new Date() },
                  { where: { id: share.id } }
                )
              } else {
                itemStatus = mapStatus(result, Boolean(share.manualMatch))
                // works 逐作品 TMDB 富化：识别名 → tmdbId/年份/海报，作品页聚合靠它
                result.franchiseTitle = share.tmdbMeta?.title ?? null
                result.fallbackTitle = share.title || ''
                result.treeKind = treeKind
                await enrichWorks(result, treeKind)
                // item 化双写（.docs/09-22 步骤4）：识别产物落 share_item（读路径切换后旧 map 边停写）
                void shareItemService
                  .syncShareItems(share.id, (share.tmdbMeta ?? null) as any, ((result as any).works ?? []) as any)
                  .catch((e: any) => logError(`[AiReview:code] 批量写 share_item 失败 ${share.id}: ${String(e?.message || e).slice(0, 160)}`))
                // P5-8.8 + M5：works/worksCount 是 review→enrich→attach 的运输字段，落 aiReviewResult 前剥离
                delete (result as any).works
                delete (result as any).worksCount
                // ⚠️ 审查永不写 tmdbMeta（见文件头边界说明）
                const update: Record<string, unknown> = {
                  aiReviewStatus: itemStatus,
                  aiReviewResult: result,
                  aiReviewedAt: new Date()
                }
                if (apply) {
                  if (itemStatus === 'offline_illegal') update.status = 1
                }
                await Share.update(update, { where: { id: share.id } })
                logInfo(
                  `[AiReview:code] [${index + 1}/${rows.length}] ${itemStatus} ${shortTitle} kind=${result.kind} match=${result.match}(${result.matchConfidence}) legal=${result.legal}(${result.legalConfidence})`
                )
              }
            } else {
              // llm 引擎：LLM 网关四项审查（计费通道，外网/内网按 AI_REVIEW_PROVIDER 决定）
              const userPrompt = buildUserPrompt({
                  title: share.title || '',
                  platform: share.platform || '',
                  tmdbMeta: share.tmdbMeta
                    ? {
                        title: share.tmdbMeta.title,
                        originalTitle: share.tmdbMeta.originalTitle ?? null,
                        mediaType: share.tmdbMeta.mediaType,
                        year: share.tmdbMeta.year ?? null,
                        tmdbId: share.tmdbMeta.tmdbId,
                        notFound: share.tmdbMeta.notFound
                      }
                    : null,
                  treeText: sampleTree(tiny.tree),
                  treeEvidenceText: buildTreeEvidenceText(tiny.tree, share.title || ''),
                  treeKind
                })

                let { text: raw } = await chat({ system: systemPrompt, user: userPrompt })
                let result: Record<string, any>
                try {
                  result = parseReviewOutput(raw)
                } catch {
                  // 解析失败：整条重试一次（LLM 偶发不守格式）
                  const retry = await chat({ system: systemPrompt, user: userPrompt + '\n\n（再次强调：只输出一个 JSON 对象，不要任何解释或围栏）' })
                  raw = retry.text
                  result = parseReviewOutput(raw)
                }

                // 2026-12-07 P0-2：LLM 单元归约（分集收敛/同名合并/低信号拒绝），先于富化与建边
                const normalized = normalizeLlmWorks({
                  works: Array.isArray(result.works) ? result.works : [],
                  shareTitle: share.title || '',
                  tree: tiny.tree,
                  treeKind,
                  shape: detectTreeShapeSignals(tiny.tree)
                })
                result.works = normalized.works
                result.mergedWorks = normalized.mergedWorks
                result.rejectedWorks = normalized.rejectedWorks

                // 2026-12-09 占位 meta 豁免兜底：LLM 若无视 prompt 仍对占位（日期/纯数字标题、
                // tmdbId<=0/notFound）判 mismatch，强制改 not_applicable——「没绑定」不等于「绑错了」。
                // works 不受影响，照常富化建边；仅避免 aiReviewStatus 被误标 unbound 卡死链路。
                const llmMetaId = Number(share.tmdbMeta?.tmdbId)
                if (share.tmdbMeta && (share.tmdbMeta.notFound === true || !Number.isFinite(llmMetaId) || llmMetaId <= 0)
                  && result.match === 'mismatch') {
                  result.match = 'not_applicable'
                  result.matchConfidence = 0
                  result.matchEvidence = ['tmdbMeta 为占位（富化失败），无有效作品绑定可供匹配校验']
                  result.suggestedTitle = null
                }

                itemStatus = mapStatus(result, Boolean(share.manualMatch))
                // 0922 T6.2：LLM 引擎恢复 works 产出；franchiseTitle 传给富化（相对部名重搜）→
                // enrichWorks → syncShareItems 写 share_item（item 化后不再挂 map 边）。
                // ⚠️ AI 永不写 tmdbMeta（见文件头边界说明）
                result.franchiseTitle = share.tmdbMeta?.title ?? null
                result.fallbackTitle = share.title || ''
                result.treeKind = treeKind
                await enrichWorks(result, treeKind)
                const worksCount = Array.isArray(result.works) ? result.works.length : 0
                // item 化双写（.docs/09-22 步骤4）
                await shareItemService.syncShareItems(
                  share.id,
                  share.tmdbMeta ?? null,
                  (Array.isArray(result.works) ? result.works : []) as any
                )
                // P5-8.8 教训：写库前剥除 works/worksCount，否则 aiReviewResult JSON 含这两个字段
                delete (result as any).works
                delete (result as any).worksCount
                const update: Record<string, unknown> = {
                  aiReviewStatus: itemStatus,
                  aiReviewResult: result,
                  aiReviewedAt: new Date()
                }
                if (apply) {
                  if (itemStatus === 'offline_illegal') update.status = 1
                }
                await Share.update(update, { where: { id: share.id } })
                logInfo(
                  `[AiReview] [${index + 1}/${rows.length}] ${itemStatus} ${shortTitle} kind=${result.kind} match=${result.match}(${result.matchConfidence}) legal=${result.legal}(${result.legalConfidence}) works=${worksCount}`
                )
              }
            }
          }
        } catch (e: any) {
          if (e instanceof LlmFatalError) {
            // 额度/权限类不可恢复错误：熔断（并发下置共享标志，各 worker 不再领新行）
            abortedLocal = true
            summary.aborted = true
            logError(`[AiReview] LLM 熔断中止：${e.message}`)
            return
          }
          if (e instanceof LlmContentRejectedError) {
            // MiniMax 输入侧敏感拦截（new_sensitive）：主审查的标题/文件名进不了请求体，
            // 换净化输入重审（标题脱敏 + 树只给结构统计零文件名）；再失败标记待人工
            itemStatus = 'content_blocked'
            try {
              const treeS = share.fileTree?.tree ?? null
              const sanitized = buildSanitizedReviewPrompt({
                titleLength: (share.title || '').length,
                platform: share.platform || '',
                summary: summarizeTreeStructure(treeS)
              })
              const sr = await chat({ system: sanitized.system, user: sanitized.user, maxTokens: 1024 })
              const verdict = parseSanitizedVerdict(sr.text)
              const update: Record<string, unknown> = {
                aiReviewStatus: mapStatus(verdict as any, Boolean(share.manualMatch)),
                aiReviewResult: {
                  sanitized: true,
                  ...verdict,
                  contentRejected: String(e?.message || e).slice(0, 160)
                },
                aiReviewedAt: new Date()
              }
              if (apply) {
                if (update.aiReviewStatus === 'offline_illegal') update.status = 1
              }
              await Share.update(update, { where: { id: share.id } })
              itemStatus = String(update.aiReviewStatus)
              logInfo(`[AiReview] 敏感拒审→净化重审 ${itemStatus} ${shortTitle} legal=${verdict.legal}(${verdict.legalConfidence}) 依据: ${verdict.legalEvidence}`)
            } catch (se: any) {
              logError(`[AiReview] 敏感拒审且净化重审失败，标记待人工 ${shortTitle}: ${String(se?.message || se).slice(0, 120)}`)
              try {
                await Share.update(
                  { aiReviewStatus: 'content_blocked', aiReviewResult: { contentRejected: String(e?.message || e).slice(0, 160), sanitizeFailed: String(se?.message || se).slice(0, 160) }, aiReviewedAt: new Date() },
                  { where: { id: share.id } }
                )
              } catch {
                /* 落标记失败则仅计数 */
              }
            }
          } else {
            itemStatus = 'failed'
            logError(`[AiReview] 单条审查失败 ${shortTitle}: ${String(e?.message || e)}`)
            try {
              await Share.update({ aiReviewStatus: 'failed', aiReviewedAt: new Date() }, { where: { id: share.id } })
            } catch {
              /* 落失败标记失败则仅计数 */
            }
          }
        }

        summary.stats[itemStatus] = (summary.stats[itemStatus] || 0) + 1
        itemMs.push(Date.now() - rowStart)
        doneCount++
        await realtimeEventBus.publish({
          key: progressKey,
          data: { done: doneCount, total: rows.length, shareId: share.id, title: share.title, status: itemStatus }
        })
        // 2026-12-13：把「进行中」消息原位升级为活进度行（与其他 SequentialItemJob 一致），
        // 用户能从铃铛看到「第 N/M 条：标题」，不再永久停在"开始识别 N 条…"
        if (_progressMessageId && options.userId) {
          void messageService.updateTaskProgress({
            messageId: _progressMessageId,
            userId: options.userId,
            type: 'ai-review',
            jobId: runId,
            content: `第 ${doneCount}/${rows.length} 条：${shortTitle}`
          }).catch(() => {})
        }
      }

      if (workerCount === 1) {
        // 串行：保持原节奏（条间隔限速对网关友好）
        while (cursor < rows.length && !abortedLocal) {
          await processRow(cursor++)
          if (cursor < rows.length && intervalMs > 0 && engine === 'llm') await new Promise((r) => setTimeout(r, intervalMs))
        }
      } else {
        // 并发：N 路 worker 共享游标；条间隔只约束领新行的节奏（防瞬时并发冲击网关）
        const worker = async () => {
          for (;;) {
            if (abortedLocal || cursor >= rows.length) return
            const myIndex = cursor++
            await processRow(myIndex)
            if (intervalMs > 0 && engine === 'llm') await new Promise((r) => setTimeout(r, intervalMs))
          }
        }
        await Promise.all(Array.from({ length: workerCount }, () => worker()))
      }
      // 缓存命中统计（内部自行落日志）；必须独立调用：
      // 此前写成 logInfo(summarize('aiReview') `...`) 缺逗号被解析为 tagged template，
      // summarize 返回 void → 运行时 TypeError，:finished 事件发布被跳过
      metaCacheService.summarize('aiReview')
      logInfo(
        `[AiReview] 本轮完成：total=${summary.total} stats=${JSON.stringify(summary.stats)} applied=${JSON.stringify(summary.applied)} aborted=${summary.aborted} 耗时=${((Date.now() - roundStart) / 1000).toFixed(0)}s 平均=${itemMs.length ? (itemMs.reduce((a, b) => a + b, 0) / itemMs.length / 1000).toFixed(1) : '-'}s/条 并发=${workerCount}`
      )
      await realtimeEventBus.publish({ key: createShareAiReviewEventKey(runId, 'finished'), data: summary })
      if (options.userId) {
        const statText = Object.entries(summary.stats).map(([k, v]) => `${k} ${v}`).join('，') || '无结果'
        const finalTitle = `${taskLabel}${summary.aborted ? '中断' : '完成'}`
        const finalContent = `共 ${summary.total} 条：${statText}`
        const finalLevel: 'warning' | 'info' = summary.aborted ? 'warning' : 'info'
        if (_progressMessageId) {
          // 2026-12-13：有进行中行则原位改写为终态，前端按 id upsert——
          // 不再新建完成行，从根上消除「进行中」永久占位
          await messageService.finalizeTaskMessage({
            messageId: _progressMessageId,
            userId: options.userId,
            type: 'ai-review',
            title: finalTitle,
            level: finalLevel,
            content: finalContent
          })
        } else {
          // 无进行中行（如无 userId 触发点，理论上不会进此分支）保留新建回执兜底
          void messageService.notifyTaskEvent({
            userId: options.userId,
            type: 'ai-review',
            jobId: runId,
            level: finalLevel,
            title: finalTitle,
            content: finalContent
          })
        }
      }
      return summary
    } finally {
      this.running = false
    }
  }
}

export const aiReviewService = new AiReviewService()

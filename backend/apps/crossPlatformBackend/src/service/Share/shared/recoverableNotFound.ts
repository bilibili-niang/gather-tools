/**
 * 可恢复 notFound 判定（2026-12-07 作品未识别治理；2026-12-08 追加无噪声盲区）
 *
 * 背景：富化链路曾用弱清洗 cleanName 生成查询词，技术词/站点水印/HTML 实体
 * 没剥干净 → 整串送 TMDB 必空 → 条目创建即 notFound 且永不重搜（24,372 条）。
 * P0 已修清洗，本模块识别"当年被弱清洗坑、现在强清洗能救"的存量条目，
 * 供管理端精准重刮（禁止全量 24k 重搜打爆搜索源）。
 *
 * 两类受害者：
 *  A. 带噪声（analyzRecoverable）：强清洗确实改变标题——12-07 已治理；
 *  B. 无噪声盲区（analyzeBlindspot）：标题本身干净却创建即 notFound——12-08 新定位。
 *
 * 判定（保守，宁可漏不可错）：
 * 1. 强清洗后查询词有效（≥2 CJK 或 ≥4 拉丁）；
 * 2A. 强清洗确实改变了标题（说明原题带噪声）；
 * 2B. 标题无噪声但为影视类，且不含明确非影视标记；
 * 3. 清洗结果不能过短（防「2012」这类纯数字被误判可恢复）。
 */
import { cleanSearchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'

export interface RecoverableResult {
  recoverable: boolean
  cleanedTitle: string
  reason: string
}

export interface BlindspotResult {
  blindspot: boolean
  cleanedTitle: string
  reason: string
}

/** 查询词有效性：≥2 CJK 或 ≥4 拉丁（与 ItemAutoMatchService.queryValid 同口径） */
function hasSearchSignal(q: string): boolean {
  const cjk = (q.match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (q.match(/[A-Za-z]/g) ?? []).length
  return cjk >= 2 || latin >= 4
}

/**
 * 明确非影视标记：命中即不进盲区重刮（与 treeShape nonFilm 语义对齐，标题层保守判定）。
 * 这些条目 TMDB 多无实体，或被宽松守卫误绑到相近影视条目，重刮无收益且有错配风险。
 */
const NON_FILM_TITLE = /AI\s*短剧|动态漫|有声小说|有声书|广播剧|课程|教程|软件|APP|Excel|Photoshop/i

/**
 * 资源包分发特征（2026-12-08 B 类错配治理）：游戏/软件/资料包标题常带平台、版本号、
 * 激活/破解、游戏术语、网盘客户端、容量标记——影视资源标题理论上不带这些词。
 * 生产 matched 1200 条抽样命中 0，notFound 600 条抽样命中 1.2%（全为 B 类错配或泛标题），
 * 零误伤证据充分。命中即不进重刮通道（带噪声 + 盲区均拦）。
 * 注意：不纳"集数+完结"弱信号（matched 中有 `古墓丽影 8集全 第1季` 真影视，会误伤）。
 */
const RESOURCE_PACKAGE = /PC\s*\+|安卓|Windows|PS5|Switch|Xbox|联机版|中文联机|最新版\s*v?\d|v?\d+\.\d+\.\d+|v\d+重制|版本v?\d|激活版|纯净版|绿色版|破解版|去广告|去更新|永久激活|定制专版|注册码|序列号|本地部署|MOD|神器|修改器|作弊|汉化补丁|资料大全|使用技巧|公开课|讲义|电子书|网课|夸克网盘|迅雷云盘|百度网盘|阿里云盘|网盘TV版|\[\d+(\.\d+)?[MG]B\]|【\d+(\.\d+)?[MG]B】|\d+(\.\d+)?GB/i

/**
 * 合集/系列标题：一个资源含多部作品，单作品绑定模型不适用，重刮必错配或无效。
 * 只在盲区通道排除（带噪声通道的历史行为不变）。
 */
const COLLECTION_TITLE = /合集|系列|珍藏|典藏|\d+\s*部(电影|剧)|全\d+\s*(集|部)|精选|TOP\s*\d+/i

export function analyzeRecoverable(title: string): RecoverableResult {
  const raw = String(title ?? '')
  const cleaned = cleanSearchQuery(raw)
  if (!cleaned) return { recoverable: false, cleanedTitle: '', reason: '清洗后为空' }
  if (!hasSearchSignal(cleaned)) return { recoverable: false, cleanedTitle: cleaned, reason: '清洗后无有效搜索信号' }
  if (RESOURCE_PACKAGE.test(raw)) return { recoverable: false, cleanedTitle: cleaned, reason: '资源包分发特征，非影视作品' }
  if (cleaned === raw.trim()) return { recoverable: false, cleanedTitle: cleaned, reason: '标题无噪声，非弱清洗受害者' }
  if (cleaned.length < 2) return { recoverable: false, cleanedTitle: cleaned, reason: '清洗结果过短' }
  return { recoverable: true, cleanedTitle: cleaned, reason: '标题含可剥离噪声' }
}

/** 是否为可恢复的 notFound（管理端批量重刮的筛选谓词） */
export function isRecoverableNotFound(title: string): boolean {
  return analyzeRecoverable(title).recoverable
}

/**
 * 无噪声盲区判定（2026-12-08）：标题强清洗后无变化，但有有效搜索信号、且非明确非影视标记。
 * 与 analyzeRecoverable 互补：两者不重叠（本函数显式排除"强清洗改变标题"的带噪声受害者）。
 * 注意：kind 限制（movie/tv）由调用方 listRecoverableNotFound 施加，本函数只判标题。
 */
export function analyzeBlindspot(title: string): BlindspotResult {
  const raw = String(title ?? '')
  const cleaned = cleanSearchQuery(raw)
  if (!cleaned) return { blindspot: false, cleanedTitle: '', reason: '清洗后为空' }
  if (!hasSearchSignal(cleaned)) return { blindspot: false, cleanedTitle: cleaned, reason: '清洗后无有效搜索信号' }
  if (cleaned.length < 2) return { blindspot: false, cleanedTitle: cleaned, reason: '清洗结果过短' }
  if (NON_FILM_TITLE.test(raw)) return { blindspot: false, cleanedTitle: cleaned, reason: '明确非影视标记' }
  if (RESOURCE_PACKAGE.test(raw)) return { blindspot: false, cleanedTitle: cleaned, reason: '资源包分发特征，非影视作品' }
  if (COLLECTION_TITLE.test(raw)) return { blindspot: false, cleanedTitle: cleaned, reason: '合集/系列标题，非单作品' }
  if (cleaned !== raw.trim()) return { blindspot: false, cleanedTitle: cleaned, reason: '标题含可剥离噪声，归 recoverable 通道' }
  return { blindspot: true, cleanedTitle: cleaned, reason: '无噪声且为影视类查询词' }
}

/** 是否为无噪声盲区 notFound（管理端盲区重刮的筛选谓词） */
export function isBlindspotNotFound(title: string): boolean {
  return analyzeBlindspot(title).blindspot
}

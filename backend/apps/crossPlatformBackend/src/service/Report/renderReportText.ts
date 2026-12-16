/**
 * 日报正文渲染（纯函数，无 ORM 依赖——单测可直接 import）
 */
import type { ReportData } from './MailReportService'
import { shareSourceLabel } from '@/config/shareEnums'
import { fmtReportTime as fmt } from './reportFormat'

export type { ReportData }

export function renderReportText(data: ReportData): string {
    const L: string[] = []
    L.push(`攒点工具 · 数据日报（统计窗口：${data.windowStart} ~ ${fmt(data.generatedAt)} 北京时间）`)
    L.push('')
    L.push('【数据健康度】')
    L.push(`资源总数 ${data.health.total} ｜ 活链 ${data.health.valid} ｜ 失效率 ${data.health.rates.invalidRate}%`)
    L.push(`建树率 ${data.health.rates.treeRate}% ｜ TMDB 匹配率 ${data.health.rates.tmdbRate}% ｜ 提码率 ${data.health.rates.extractRate}%`)
    L.push(`缺口：活链无树 ${data.health.gaps.liveNoTree} ｜ TMDB 缺失 ${data.health.gaps.tmdbMissing} ｜ 夸克缺 fid ${data.health.gaps.quarkNoFid}`)
    L.push('')
    L.push(`【收录增量（自 ${data.windowStart}）】`)
    L.push(`新增资源 ${data.ingest.newTotal} 条`)
    for (const p of data.ingest.byPlatform.slice(0, 6)) L.push(`  · ${p.platform}: ${p.n}`)
    L.push(`  来源分布: ${data.ingest.bySource.map(s => `${shareSourceLabel(s.source)}=${s.n}`).join(' / ') || '无'}`)
    L.push('')
    L.push('【流水线产出】')
    L.push(`建树 ${data.pipeline.treesBuilt} ｜ TMDB 刮削 ${data.pipeline.metaEnriched}`)
    L.push(`AI 审查: passed=${data.pipeline.reviewed.passed} suspicious=${data.pipeline.reviewed.suspicious} 下架=${data.pipeline.reviewed.offline_illegal}`)
    L.push('')
    L.push('【队列积压】')
    L.push(`无树余量 ${data.backlog.noTree} ｜ 待审 ${data.backlog.aiReviewPending} ｜ unbound(广告壳) ${data.backlog.unbound} ｜ suspicious 待人工 ${data.backlog.suspiciousTotal}`)
    L.push('')
    L.push('【定时任务（现役任务最近一轮）】')
    const bad = data.jobHealth.filter(j => j.status !== 'success' && j.status !== 'running')
    for (const j of bad) L.push(`  ✕ ${j.name}: ${j.status} @ ${j.lastRunAt}`)
    if (bad.length === 0) L.push('  全部正常')
    L.push(`（共 ${data.jobHealth.length} 个任务）`)
    return L.join('\n')

}

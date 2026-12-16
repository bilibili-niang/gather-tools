/**
 * 日报 HTML 渲染（纯函数，无 ORM 依赖——单测可直接 import）
 * v2（2026-10-13）：行文自然化 + 移动端优先——窄宽卡片、两列指标、小字号、克制配色。
 * 邮件客户端兼容约束：内联样式、表格布局、不用 media query（126/163 会剥 style 块）。
 */
import type { ReportData } from './MailReportService'
import { shareSourceLabel } from '@/config/shareEnums'
import { fmtReportTime as fmt } from './reportFormat'

export type { ReportData }

/** 指标格：50% 宽两列排，移动端自然换行 */
function tile(value: string, label: string, color = '#222b3a'): string {
  return `<td width="50%" style="padding:8px 6px;">
    <div style="font-size:18px;font-weight:700;color:${color};">${value}<span style="font-size:12px;font-weight:400;color:#8a94a6;"> ${label}</span></div>
  </td>`
}

function row(k: string, v: string, vColor = '#222b3a'): string {
  return `<tr>
    <td style="padding:4px 0;font-size:13px;color:#6b7686;">${k}</td>
    <td align="right" style="padding:4px 0;font-size:13px;color:${vColor};font-weight:600;">${v}</td>
  </tr>`
}

/** 分布条：移动端满宽，标签+数值同行紧凑 */
function bar(label: string, n: number, max: number): string {
  const pct = max > 0 ? Math.max(3, Math.round((n / max) * 100)) : 3
  return `<tr>
    <td style="padding:3px 0;">
      <table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="font-size:12px;color:#6b7686;padding-right:8px;white-space:nowrap;">${label}</td>
        <td><div style="background:#edf1f7;border-radius:3px;height:12px;">
          <div style="background:#4f7cff;border-radius:3px;height:12px;width:${pct}%;"></div>
        </div></td>
        <td align="right" style="font-size:12px;color:#222b3a;font-weight:600;padding-left:8px;">${n}</td>
      </tr></table>
    </td>
  </tr>`
}

const CARD = 'background:#fff;border:1px solid #e7ebf2;border-radius:10px;padding:14px 16px;margin-bottom:12px'
const H = 'font-size:13px;font-weight:700;color:#222b3a;margin:0 0 8px'

export function renderReportHtml(data: ReportData): string {
  const { health, ingest, pipeline, backlog, jobHealth } = data
  const maxPlatform = Math.max(...ingest.byPlatform.map(p => p.n), 1)
  const platformBars = ingest.byPlatform.slice(0, 6).map(p => bar(p.platform, p.n, maxPlatform)).join('')
  const sourceText = ingest.bySource.map(s => `${shareSourceLabel(s.source)}=${s.n}`).join('、') || '无'

  // 行文：一句话概括，像同事写的值班记录
  const ingestSentence =
    ingest.newTotal > 0
      ? `这次统计窗口内新收了 <b>${ingest.newTotal}</b> 条资源（${sourceText}），分平台情况：`
      : '这段时间没有新增收录，属于正常静默。'

  // running = 正在执行，不是异常；never = 从未跑过（新任务/停摆），要点名
  const failedJobs = jobHealth.filter(j => j.status !== 'success' && j.status !== 'running')
  const jobLine = failedJobs
    .map(j => `<span style="background:#fdecec;color:#c94f4f;font-size:12px;padding:2px 8px;border-radius:4px;margin-right:6px;">${j.name} ${j.status}</span>`)
    .join('')
  const jobBlock = failedJobs.length
    ? `<div style="margin-top:2px;">${jobLine}<span style="font-size:12px;color:#8a94a6;">需要看一眼</span></div>`
    : `<div style="font-size:12px;color:#8a94a6;">全部 ${jobHealth.length} 个任务运行正常。</div>`

  const invalidColor = health.rates.invalidRate > 20 ? '#c94f4f' : '#222b3a'
  const warn = (n: number) => (n > 0 ? '#c07a1f' : '#222b3a')

  return `<!DOCTYPE html>
<html><body style="margin:0;padding:0;background:#f4f6f9;">
<div style="max-width:560px;margin:0 auto;padding:14px 10px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;">

  <div style="font-size:15px;font-weight:700;color:#222b3a;padding:2px 4px 10px;">
    攒点工具数据日报
    <span style="font-weight:400;font-size:12px;color:#8a94a6;">${fmt(data.generatedAt)}</span>
  </div>
  <div style="font-size:12px;color:#8a94a6;padding:0 4px 8px;">统计窗口：${data.windowStart} ~ ${fmt(data.generatedAt)}（北京时间）</div>

  <div style="${CARD}border-top:3px solid #4f7cff;">
    <table width="100%" cellpadding="0" cellspacing="0">
      <tr>${tile(String(health.total), '资源总数')}${tile(health.rates.treeRate + '%', '建树率')}</tr>
      <tr>${tile(health.rates.tmdbRate + '%', 'TMDB 匹配')}${tile(health.rates.invalidRate + '%', '失效率', invalidColor)}</tr>
    </table>
    <div style="font-size:12px;color:#8a94a6;margin-top:6px;border-top:1px solid #f0f3f8;padding-top:6px;">
      缺口：活链无树 ${health.gaps.liveNoTree} · TMDB 缺失 ${health.gaps.tmdbMissing} · 夸克缺 fid ${health.gaps.quarkNoFid}
    </div>
  </div>

  <div style="${CARD}">
    <div style="${H}">收录</div>
    <div style="font-size:13px;color:#3c4658;line-height:1.6;">${ingestSentence}</div>
    ${ingest.newTotal > 0 ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px;">${platformBars}</table>` : ''}
  </div>

  <div style="${CARD}">
    <div style="${H}">处理进展</div>
    <table width="100%" cellpadding="0" cellspacing="0">
      ${row('新建文件树', pipeline.treesBuilt + ' 个')}
      ${row('TMDB 刮削', pipeline.metaEnriched + ' 条')}
      ${row('AI 审查通过', pipeline.reviewed.passed + ' 条', '#1e9e5a')}
      ${row('可疑待人工', pipeline.reviewed.suspicious + ' 条', warn(pipeline.reviewed.suspicious))}
      ${row('违法下架', pipeline.reviewed.offline_illegal + ' 条', warn(pipeline.reviewed.offline_illegal))}
    </table>
  </div>

  <div style="${CARD}">
    <div style="${H}">还压着的活</div>
    <table width="100%" cellpadding="0" cellspacing="0">
      ${row('无树余量', String(backlog.noTree))}
      ${row('待审资源', String(backlog.aiReviewPending))}
      ${row('广告壳（unbound）', String(backlog.unbound), warn(backlog.unbound))}
      ${row('待人工复核', String(backlog.suspiciousTotal), warn(backlog.suspiciousTotal))}
    </table>
  </div>

  <div style="${CARD}">
    <div style="${H}">定时任务</div>
    ${jobBlock}
  </div>

  <div style="font-size:11px;color:#a6aebc;padding:2px 4px;">攒点工具 · 系统自动发送</div>
</div>
</body></html>`
}

/**
 * Cron 模块入口
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §6.1 / §12.1-1
 *
 * initCron()：
 *   1. seed 内置任务到 cron_job 表（幂等：按 type+name 判重，默认 enabled）
 *   2. 启动调度器（加载所有 enabled 任务）
 *
 * 内置 seed 承接旧 service/Cron/schedulerService.ts 的行为（shareMaintain 默认启用），
 * 并预置 panCrawl 示例任务（默认停用，需在管理页手动启用，避免开发环境意外爬取）。
 */
import { scheduler } from './scheduler'
import CronJobRepository from '@/repository/CronJobRepository'
import { detailOnlyLogger } from '@/config/log4j'

export { scheduler } from './scheduler'
export { getJobTypes, jobRegistry } from './jobs'
export { validateCronExpression, getNextRun } from './cronParser'

interface BuiltinJobSeed {
  name: string
  type: string
  description: string
  scheduleType: 'cron' | 'interval' | 'once'
  schedule?: string
  intervalValue?: number
  intervalUnit?: 'minute' | 'hour' | 'day'
  randomDelayMin?: number
  randomDelayMax?: number
  config?: any
  enabled: boolean
}

/** 内置任务 seed（幂等写入） */
export const BUILTIN_JOB_SEEDS: BuiltinJobSeed[] = [
  {
    name: '条目自动匹配（内置）',
    type: 'itemAutoMatch',
    description: '未匹配平台条目按标题自动搜索 TMDB/优酷/Bangumi 等并收录元数据；未命中标 notFound',
    scheduleType: 'cron',
    schedule: '0 */6 * * *',
    enabled: true,
    config: {
      batchSize: 200
    }
  },
  {
    name: '重复作品条目收敛（内置）',
    type: 'itemDedup',
    description: '成员已全部归属某平台条目的标题键条目自动合并，消除同名双卡（零外部搜索，默认关闭待验证）',
    scheduleType: 'cron',
    schedule: '0 3 * * *',
    enabled: false,
    config: {
      batchSize: 100
    }
  },
  {
    name: 'Share 维护（内置）',
    type: 'shareMaintain',
    description: '长期无访问下架 / 举报阈值下架 / 分类统计巡检，迁移自旧内置调度',
    scheduleType: 'interval',
    intervalValue: 30,
    intervalUnit: 'minute',
    enabled: true
  },
  {
    name: '网盘爬取（每4-6小时随机）',
    type: 'panCrawl',
    description: '从豆瓣等网站获取热门影视，自动搜索网盘资源并导入 Share',
    scheduleType: 'cron',
    schedule: '0 */4 * * *',
    randomDelayMin: 0,
    randomDelayMax: 120,
    config: {
      keywordLimit: 20,
      pageLimit: 1,
      autoImport: true
    },
    // 默认停用：爬取属外部请求行为，由管理员在管理页确认后手动启用
    enabled: false
  },
  {
    type: 'contentDedup',
    name: '同内容冗余去重（每日）',
    description: '每日扫描冗余链接：同平台+同文件大小+同文件名（同一文件重发），组内保留最新活链其余下架并注明原因',
    scheduleType: 'cron',
    schedule: '0 7 * * *',
    enabled: true,
    config: { dryRun: false }
  },
  {
    type: 'mailReport',
    name: '邮件数据日报（每日 9/21 点）',
    description: '每日 9:00/21:00 邮箱推送数据日报：健康度/收录增量/流水线产出/队列积压/任务健康；SMTP 凭据存 cron_config mail_report_config',
    scheduleType: 'cron',
    schedule: '0 9,21 * * *',
    enabled: true,
    config: { dryRun: false }
  },
  {
    type: 'quarkKeepAlive',
    name: '夸克 Cookie 保活（每日）',
    description: '每日触发夸克 cookie 滑动续期，保持在线播放链路 cookie 长久有效',
    scheduleType: 'interval',
    intervalValue: 1440,
    intervalUnit: 'minute',
    enabled: true,
    config: {}
  },
  {
    type: 'quarkDirectUrlWarm',
    name: '夸克直链预热（每2小时）',
    description: '按最近播放记录预热热门视频的夸克 CDN 直链缓存（2.5h 有效），首播/拖动免走 10~20s 全链路',
    scheduleType: 'interval',
    intervalValue: 120,
    intervalUnit: 'minute',
    enabled: true,
    config: { limit: 20 }
  },
  {
    type: 'treeRefresh',
    name: '文件树补全（每2小时）',
    description: '定时爬取资源树：优先补从未建树的，其次重探 10 天未更新的旧树（每批≤1000）',
    scheduleType: 'interval',
    intervalValue: 120,
    intervalUnit: 'minute',
    // 生产已由管理员手动建行启用（seed 幂等按 type+name 判重不会覆盖既有行）；
    // 默认值保持停用语义，新环境部署后由管理员确认开启。批次完成统计自动回写 cron_log，
    // 管理后台「任务详情」可看每批的更新/无树/失败计数
    enabled: false,
    config: { enableStaleRefresh: true, staleDays: 10 }
  },
  {
    name: '执行日志清理（内置）',
    type: 'dataClean',
    description: '清理过期的定时任务执行日志',
    scheduleType: 'interval',
    intervalValue: 24,
    intervalUnit: 'hour',
    config: { logRetentionDays: 90 },
    enabled: true
  },
  {
    // R11 资源健康度日报：纯读库统计无外部请求，默认启用
    name: '资源健康度日报（内置）',
    type: 'shareHealth',
    description: '每日采集资源健康度快照（总量/失效率/提码率/建树率/TMDB 覆盖率/缺口）落 share_health_snapshot',
    scheduleType: 'interval',
    intervalValue: 24,
    intervalUnit: 'hour',
    config: { snapshot: true },
    enabled: true
  },
  {
    // R12 管线告警巡检：纯读库巡检；发送仅在 cron_config alert_config.webhookUrl 配置后发生
    name: '管线告警巡检（内置）',
    type: 'alertCheck',
    description: '巡检调度连续失败/爬取任务连续失败，超阈值经 webhook 告警（配置在 cron_config alert_config，未配渠道仅记录）',
    scheduleType: 'interval',
    intervalValue: 30,
    intervalUnit: 'minute',
    enabled: true
  },
  {
    // R1 失效自动换源：产生真实搜索请求与写库，默认停用——管理员确认稳定后手动启用
    name: '失效自动换源（内置）',
    type: 'resupply',
    description: '对失效且有 TMDB 元数据的资源自动搜索同平台替代链接并入库（多版本并存，冷却 7 天）',
    scheduleType: 'interval',
    intervalValue: 24,
    intervalUnit: 'hour',
    config: { batchLimit: 3 },
    enabled: false
  },
  {
    // R2 剧集追更：产生 TMDB API 调用与真实搜索写库，默认停用——管理员确认后手动启用
    name: '剧集追更（内置）',
    type: 'tvFollow',
    description: '比对 TMDB 最新集数与本地文件树进度，发现新集自动搜索同平台资源入库（配额分批轮询）',
    scheduleType: 'interval',
    intervalValue: 24,
    intervalUnit: 'hour',
    config: { batchLimit: 10 },
    enabled: false
  },
  {
    // TMDB 片单批量收录：外部请求 + 真实写库，默认停用——管理员确认后手动启用
    // 来源：.docs/09-14/TMDB片单批量收录定时任务需求.md（脚本服务端化）
    name: 'TMDB 片单收录（内置）',
    type: 'tmdbIngest',
    description: '拉取 TMDB 全球热度片单，冷却与库存过滤后分批搜网盘资源收录入库（预算制单轮）',
    scheduleType: 'interval',
    intervalValue: 6,
    intervalUnit: 'hour',
    config: { catalogType: 'tv', targetTotal: 3000, batchBudget: 4, batchSize: 50 },
    enabled: false
  },
  {
    // AI 资源审查（0922 T6.1）：2026-12-02 起启用 LLM 引擎（engine=llm）——
    // 新 prompt 识别作品名 + normalizeWorkQueryTitle 清洗，修复特殊符号文件名识别失真。
    // 旧默认 engine=code / enabled=false 已弃用；seed 幂等，存量任务需在 cron_job 表同步改。
    name: 'AI 资源审查（内置）',
    type: 'aiReview',
    description: '按文件树自动识别资源分类/类型/内容清单并挂作品边，结果写回 share.aiReview* 三列；engine=llm 走 LLM 网关（计费通道）',
    scheduleType: 'interval',
    intervalValue: 6,
    intervalUnit: 'hour',
    config: { engine: 'llm', limit: 20, apply: true, intervalMs: 1000 },
    enabled: true
  },
  {
    // 资源刮削（2026-10-10，aliyunpanshare 导入配套）：文件树识别内容类型 → 路由多源
    // （书籍 Google Books/豆瓣；影视 TMDB 树匹配/标题搜索/优酷；日文 Bangumi）。
    // 队列与 treeRefresh 流水线衔接（建完树即入队），默认启用兜住 excel 导入存量
    name: '资源刮削（内置）',
    type: 'metaEnrich',
    description: '按文件树自动识别内容类型并路由多源刮削（书籍→Google Books/豆瓣；影视→TMDB/优酷；日文→Bangumi），只处理已建树且从未刮削的资源',
    scheduleType: 'interval',
    intervalValue: 2,
    intervalUnit: 'hour',
    config: { batchLimit: 500 },
    enabled: true
  },
  {
    name: 'TG 网盘频道抓取（内置）',
    type: 'telegramChannel',
    description: '抓取公开频道网页版(t.me/s/)的网盘发布消息,增量解析名称/链接/提取码并入库(走 persistResource 去重+验活+建树管线)。生产需配 TG_MIRROR_BASE 指向 CF Worker 反代(t.me 国内被墙),否则持续失败但不污染数据',
    scheduleType: 'interval',
    intervalValue: 10,
    intervalUnit: 'minute',
    config: { channels: 'Netdisk_Movies,Aliyun_4K_Movies' },
    enabled: false
  },
  {
    // 工作流定时触发（2026-10-20 v2 自动化）：零业务逻辑，只按 schedule 调 workflowService.run；
    // 默认停用（无指向定义的 seed 无意义），管理员在工作流编排页建好定义后手动建此任务指向它
    name: '工作流定时触发（内置）',
    type: 'workflowTrigger',
    description: '到点触发指定工作流（definitionId 在任务配置里填）；自动触发带互斥，上一轮未结束自动跳过',
    scheduleType: 'interval',
    intervalValue: 30,
    intervalUnit: 'minute',
    config: { definitionId: 0 },
    enabled: false
  },
  {
    // 市场情报研判双时点触发（2026-11-09 需求 §5）：工作流画布定义后置（C.11），
    // 回填 definitionId 前保持停用，避免空跑无意义任务
    name: '市场情报研判触发-科技（内置）',
    type: 'workflowTrigger',
    description:
      '每日 09:00/21:00 触发科技方向研判工作流（am 盘前预测 / pm 复盘+次日展望，marketSave 节点按触发时刻自动判定 slot）；工作流定义建好后把 definitionId 填入任务配置并启用',
    scheduleType: 'cron',
    schedule: '0 9,21 * * *',
    config: { definitionId: 0 },
    enabled: false
  },
  {
    name: '市场情报研判触发-国债红利低波（内置）',
    type: 'workflowTrigger',
    description:
      '每日 09:00/21:00 触发国债&红利低波方向研判工作流（与科技定义同构，方向参数不同）；工作流定义建好后把 definitionId 填入任务配置并启用',
    scheduleType: 'cron',
    schedule: '0 9,21 * * *',
    config: { definitionId: 0 },
    enabled: false
  },
  {
    // 全市场 ETF 采集触发（2026-11-10 扩收录需求）：每日 09:10/21:10 错峰于研判双时点（09:00/21:00），
    // 批量接口轻量（tencent/sina 各 ~9 批）；工作流定义已建（导入脚本幂等建「全市场ETF采集（pan_market）」），
    // seed 先按内置停用落库，任务启用由导入脚本通过 /api/cron/jobs 直接建同名任务（seed 幂等按 type+name 不冲突）
    name: '全市场ETF采集触发（pan_market）',
    type: 'workflowTrigger',
    description:
      '每日 09:10/21:10 触发全市场 ETF 采集工作流（Top 500 按成交额，仅采集不研判，与研判双时点错峰）；definitionId 指向「全市场ETF采集（pan_market）」工作流',
    scheduleType: 'cron',
    schedule: '10 9,21 * * *',
    config: { definitionId: 0 },
    enabled: false
  },
  {
    name: '市场研判命中回填（内置）',
    type: 'marketOutlookBackfill',
    description:
      '每日 16:30 回填研判命中：am 行当日基准涨跌幅、pm 行历史日期基准涨跌幅；基准=科创50指数(1.000688)/红利低波指数(2.H30269)当日已落库快照，缺失记 skipped 不写错值',
    scheduleType: 'cron',
    schedule: '30 16 * * *',
    enabled: true,
    config: { dryRun: false }
  }
]

let initialized = false

/** seed 内置任务（幂等；单项失败不中断其余，2026-09-29 加固） */
export async function seedBuiltinJobs(): Promise<void> {
  const repo = new CronJobRepository()
  for (const seed of BUILTIN_JOB_SEEDS) {
    try {
      const existing = await repo.findByTypeAndName(seed.type, seed.name)
      if (existing) continue
      await repo.create({
        name: seed.name,
        type: seed.type,
        description: seed.description,
        scheduleType: seed.scheduleType,
        schedule: seed.schedule ?? null,
        intervalValue: seed.intervalValue ?? null,
        intervalUnit: seed.intervalUnit ?? null,
        randomDelayMin: seed.randomDelayMin ?? 0,
        randomDelayMax: seed.randomDelayMax ?? 0,
        config: seed.config ?? {},
        enabled: seed.enabled,
        createdBy: 'system'
      } as any)
      detailOnlyLogger.trace(`[Cron] 内置任务已 seed: ${seed.name} (enabled=${seed.enabled})`)
    } catch (err) {
      detailOnlyLogger.trace(`[Cron] 内置任务 seed 失败: ${seed.name}`, err)
    }
  }
}

/** 初始化定时任务系统（seed + 启动调度器），幂等 */
export async function initCron(): Promise<void> {
  if (initialized) return
  initialized = true
  await seedBuiltinJobs()
  await scheduler.init()
}

/** 停止调度（测试/退出用） */
export function shutdownCron(): void {
  scheduler.stopAll()
  initialized = false
}

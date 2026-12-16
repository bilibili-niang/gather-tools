/**
 * 资源健康度日报页（R11）
 *
 * 2026-09-12 改版：
 * - 顶部最新快照摘要卡（四率 + 三缺口），缺口/失效率卡片可点击下钻异常资源清单
 * - Tabs：健康度趋势（快照表，加统计日期范围筛选）| 异常资源（实时清单，类型/平台/关键词筛选）
 * 异常资源口径与快照指标冻结一致（ShareHealthService.collectMetrics / ShareRepository.findAbnormalPage）。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §3.2
 */
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Segmented, Tag, message } from '@pkg/ui'
import { useConfirmAction } from '@/composables/useConfirmAction'
import { useSearchTable, formatDate } from '@pkg/core'
import {
  getLatestShareHealth,
  type AbnormalType,
  type HealthMetrics,
  type LatestSnapshot,
  type ShareHealthSnapshot
} from '@/api/shareHealth'
import { LINK_STATUS_TAG_LABEL, PLATFORM_LABELS, PLATFORM_OPTIONS, platformText, tagText, translateOptions } from '@/constants/share'
import { adminBackfillFid, } from '@/api/share'
import { taskEventKey } from '@/constants/share'
import { realtimeClient } from '@/services/realtimeClient'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '资源健康度',
  order: 50,
  requiresAuth: true,
  role: 'admin',
  // 卡片锁到视口高：异常资源 20 行改为表体内部滚动，不再把整页撑高
  fillHeight: true
}

const RATE_CARDS: Array<{ key: keyof HealthMetrics['rates']; labelKey: string }> = [
  { key: 'invalidRate', labelKey: 'shareAdmin.health.metricInvalidRate' },
  { key: 'extractRate', labelKey: 'shareAdmin.health.metricExtractRate' },
  { key: 'treeRate', labelKey: 'shareAdmin.health.metricTreeRate' },
  { key: 'tmdbRate', labelKey: 'shareAdmin.health.metricTmdbRate' }
]

const GAP_CARDS: Array<{ key: keyof HealthMetrics['gaps']; labelKey: string }> = [
  { key: 'tmdbMissing', labelKey: 'shareAdmin.health.gapTmdbMissing' },
  { key: 'liveNoTree', labelKey: 'shareAdmin.health.gapLiveNoTree' },
  { key: 'notFoundStale', labelKey: 'shareAdmin.health.gapNotFoundStale' },
  { key: 'quarkNoFid', labelKey: 'shareAdmin.health.gapQuarkNoFid' }
]

/** 卡片 → 异常资源下钻映射（可点击下钻的卡片） */
const CARD_DRILLDOWN: Partial<Record<keyof HealthMetrics['rates'] | keyof HealthMetrics['gaps'], AbnormalType>> = {
  invalidRate: 'invalid',
  tmdbMissing: 'tmdbMissing',
  liveNoTree: 'liveNoTree',
  notFoundStale: 'notFoundStale',
  quarkNoFid: 'noFid'
}

// 表头 i18n key 数组（渲染时 t 解析）
const PLATFORM_TABLE_HEADER = [
  'shareAdmin.health.thPlatform',
  'shareAdmin.health.thTotal',
  'shareAdmin.health.thAlive',
  'shareAdmin.health.thTree',
  'shareAdmin.health.thMeta',
]

const ABNORMAL_TYPE_OPTIONS: Array<{ labelKey: string; value: AbnormalType }> = [
  { labelKey: 'shareAdmin.health.optInvalid', value: 'invalid' },
  { labelKey: 'shareAdmin.health.optLiveNoTree', value: 'liveNoTree' },
  { labelKey: 'shareAdmin.health.optTmdbMissing', value: 'tmdbMissing' },
  { labelKey: 'shareAdmin.health.optNotFoundStale', value: 'notFoundStale' },
  { labelKey: 'shareAdmin.health.optNoFid', value: 'noFid' },
  { labelKey: 'shareAdmin.health.optError', value: 'error' },
  { labelKey: 'shareAdmin.health.optUnchecked', value: 'unchecked' }
]

export default defineComponent({
  name: 'ShareHealthList',
  setup() {
    const { t } = useI18n()
    const latest = ref<LatestSnapshot | null>(null)
    const activeTab = ref<'trend' | 'abnormal'>('trend')
    const abnormalType = ref<AbnormalType>('invalid')
    const fidBackfilling = ref(false)
    let fidUnsubFinished: (() => void) | null = null

    /** 夸克缺口一键补 fid：触发定量重爬批次（noFid 队列，后台任务经 WS/消息盒子推进度） */
    const triggerFidBackfill = () => {
      useConfirmAction({
        title: t('shareAdmin.health.fidTitle'),
        content: () => t('shareAdmin.health.fidContent'),
        confirmText: t('shareAdmin.health.fidOk'),
        danger: true,
        onConfirm: async () => {
          fidBackfilling.value = true
          try {
            const res = await adminBackfillFid(200)
            if (res?.isSuccess()) {
              // 进度语义提示保留：开始/完成两个时机（api 层 adminBackfillFid 成功静默，无双弹）
              message.success(t('shareAdmin.health.fidStart'))
              abnormalTable.refresh()
              const latestRes = await getLatestShareHealth()
              latest.value = latestRes?.getData() ?? null
              // 批次完成回执（WS）到达时自动刷新缺口卡与清单——数字实时下降不用手动搜索
              const jobId = res.getData()?.jobId
              if (jobId) {
                const unsub = realtimeClient.subscribe(taskEventKey.fileTreeRefresh(jobId, 'finished'), () => {
                  unsub()
                  void (async () => {
                    const fresh = await getLatestShareHealth()
                    latest.value = fresh?.getData() ?? null
                    abnormalTable.refresh()
                    message.success(t('shareAdmin.health.fidDone'))
                  })()
                })
                fidUnsubFinished = unsub
              }
            }
          } finally {
            fidBackfilling.value = false
          }
        }
      })
    }

    onBeforeUnmount(() => {
      fidUnsubFinished?.()
      fidUnsubFinished = null
    })

    onMounted(async () => {
      const res = await getLatestShareHealth()
      latest.value = res?.getData() ?? null
    })

    /** 卡片下钻：切到异常资源 Tab 并定位类型 */
    const drillToAbnormal = (type: AbnormalType) => {
      abnormalType.value = type
      activeTab.value = 'abnormal'
      abnormalTable.refresh()
    }

    const renderLatest = () => {
      if (!latest.value) return null
      const { metrics, statDate, persisted } = latest.value
      const renderCard = (key: string, value: string | number, label: string, drill?: AbnormalType) => (
        <div
          key={key}
          class={['health-card', { 'is-gap': !!drill, 'is-clickable': !!drill }]}
          title={drill ? t('shareAdmin.health.drillTitle', { label }) : undefined}
          onClick={drill ? () => drillToAbnormal(drill) : undefined}
        >
          <span class="health-card-value">{value}</span>
          <span class="health-card-label">{label}</span>
        </div>
      )
      return (
        <div class="health-summary">
          <div class="health-summary-head">
            <span class="health-summary-date">{statDate}</span>
            <span class="health-summary-total">{t('shareAdmin.health.totalLabel', { n: metrics.total })}</span>
            {persisted ? (
              <Tag color="green">{t('shareAdmin.health.snapshotToday')}</Tag>
            ) : (
              <Tag color="orange">{t('shareAdmin.health.snapshotRealtime')}</Tag>
            )}
          </div>
          <div class="health-cards">
            {RATE_CARDS.map(({ key, labelKey }) =>
              renderCard(key, `${metrics.rates[key]}%`, t(labelKey), CARD_DRILLDOWN[key])
            )}
            {GAP_CARDS.map(({ key, labelKey }) =>
              renderCard(key, metrics.gaps[key], t(labelKey), CARD_DRILLDOWN[key])
            )}
          </div>
        </div>
      )
    }

    const renderPlatformRows = (metrics: HealthMetrics) => (
      <div class="platform-expand">
        <div class="platform-row platform-row-head">
          {PLATFORM_TABLE_HEADER.map(hKey => (
            <span class="platform-cell" key={hKey}>
              {t(hKey)}
            </span>
          ))}
        </div>
        {metrics.byPlatform.map(p => (
          <div class="platform-row" key={p.platform}>
            <span class="platform-cell">{p.platform}</span>
            <span class="platform-cell">{p.total}</span>
            <span class="platform-cell">{p.valid}</span>
            <span class="platform-cell">{p.hasTree}</span>
            <span class="platform-cell">{p.hasMeta}</span>
          </div>
        ))}
      </div>
    )

    // ---- 健康度趋势：统计日期范围筛选 ----
    const trendTable = useSearchTable({
      key: 'share-health-list',
      // title 在 setup 期求值（同页多表先例）；filter/table 函数式保证列头/占位随语言重算
      title: t('shareAdmin.health.trendTitle'),
      className: 'share-health-list',
      requestURL: '/api/admin/share-health/snapshots',
      filter: () => ({
        list: [
          {
            key: 'statDateFrom',
            label: t('shareAdmin.health.statFrom'),
            type: 'date-picker',
            fixed: true,
            flex: 4,
            minWidth: 170,
            config: { showTime: false, valueFormat: 'YYYY-MM-DD', placeholder: t('shareAdmin.health.dateFromPh') }
          },
          {
            key: 'statDateTo',
            label: t('shareAdmin.health.statTo'),
            type: 'date-picker',
            fixed: true,
            flex: 4,
            minWidth: 170,
            config: { showTime: false, valueFormat: 'YYYY-MM-DD', placeholder: t('shareAdmin.health.dateToPh') }
          }
        ]
      }),
      onInterceptRequest: (params: any) => ({
        current: params.current,
        size: params.size,
        statDateFrom: params.statDateFrom || undefined,
        statDateTo: params.statDateTo || undefined
      }),
      table: () => ({
        rowKey: 'id',
        columns: [
          { dataIndex: 'statDate', title: t('shareAdmin.health.colStatDate'), width: 120 },
          { dataIndex: ['metrics', 'total'], title: t('shareAdmin.health.colTotal'), width: 100 },
          {
            dataIndex: ['metrics', 'rates', 'invalidRate'],
            title: t('shareAdmin.health.colInvalidRate'),
            width: 90,
            customRender: ({ text }: any) => `${text ?? 0}%`
          },
          {
            dataIndex: ['metrics', 'rates', 'extractRate'],
            title: t('shareAdmin.health.colExtractRate'),
            width: 90,
            customRender: ({ text }: any) => `${text ?? 0}%`
          },
          {
            dataIndex: ['metrics', 'rates', 'treeRate'],
            title: t('shareAdmin.health.colTreeRate'),
            width: 90,
            customRender: ({ text }: any) => `${text ?? 0}%`
          },
          {
            dataIndex: ['metrics', 'rates', 'tmdbRate'],
            title: t('shareAdmin.health.colTmdbRate'),
            width: 120,
            customRender: ({ text }: any) => `${text ?? 0}%`
          },
          {
            dataIndex: ['metrics', 'gaps', 'liveNoTree'],
            title: t('shareAdmin.health.colLiveNoTree'),
            width: 100,
            customRender: ({ text }: any) =>
              text > 0 ? <Tag color="orange">{text}</Tag> : <Tag color="green">0</Tag>
          },
          {
            dataIndex: ['metrics', 'gaps', 'quarkNoFid'],
            title: t('shareAdmin.health.colNoFid'),
            width: 110,
            // 该指标 2026-10-06 起采集，历史快照无此字段——显示 '-' 而非误导性的 0
            customRender: ({ text }: any) =>
              text == null ? '-' : text > 0 ? <Tag color="orange">{text}</Tag> : <Tag color="green">0</Tag>
          },
          {
            dataIndex: ['metrics', 'gaps', 'tmdbMissing'],
            title: t('shareAdmin.health.colTmdbMissing'),
            width: 110,
            customRender: ({ text }: any) => `${text ?? 0}`
          },
          {
            dataIndex: 'createdAt',
            title: t('shareAdmin.health.colCollectedAt'),
            width: 160,
            customRender: ({ text }: any) => formatDate(text) || '-'
          }
        ],
        expandable: {
          expandedRowRender: (record: ShareHealthSnapshot) => renderPlatformRows(record.metrics)
        }
      })
    } as any)

    // ---- 异常资源清单：类型 Segmented + 平台/关键词筛选 ----
    const abnormalTable = useSearchTable({
      key: 'share-health-abnormal',
      title: t('shareAdmin.health.abnormalTitle'),
      className: 'share-health-abnormal',
      requestURL: '/api/admin/share-health/abnormal-resources',
      filter: () => ({
        list: [
          { key: 'keyword', label: t('shareAdmin.col.title'), type: 'input', fixed: true, flex: 4, minWidth: 200 },
          {
            key: 'platform',
            label: t('shareAdmin.col.platform'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: { options: translateOptions(PLATFORM_OPTIONS, t), placeholder: t('shareAdmin.health.allPlatform') }
          }
        ]
      }),
      onInterceptRequest: (params: any) => ({
        current: params.current,
        size: params.size,
        abnormalType: abnormalType.value,
        platform: params.platform || undefined,
        keyword: params.keyword || undefined
      }),
      table: () => ({
        rowKey: 'id',
        columns: [
          {
            dataIndex: 'title',
            title: t('shareAdmin.col.title'),
            width: 220,
            customRender: ({ record }: any) => (
              <span title={record.url}>{record.title || '-'}</span>
            )
          },
          {
            dataIndex: 'platform',
            title: t('shareAdmin.col.platform'),
            width: 110,
            customRender: ({ text }: any) => platformText(text, t) || '-'
          },
          {
            dataIndex: 'linkStatus',
            title: t('shareAdmin.col.linkStatus'),
            width: 100,
            customRender: ({ text }: any) => {
              const conf = (LINK_STATUS_TAG_LABEL as any)[text]
              return conf ? <Tag color={conf.color}>{tagText(conf, t)}</Tag> : '-'
            }
          },
          { dataIndex: 'extractCode', title: t('shareAdmin.col.extractCode'), width: 90, customRender: ({ text }: any) => text || '-' },
          {
            dataIndex: 'tmdbTitle',
            title: t('shareAdmin.health.colTmdbTitle'),
            width: 180,
            customRender: ({ record }: any) => {
              if (record.tmdbTitle) return record.tmdbTitle
              return record.tmdbNotFound
                ? <Tag color="orange">{t('shareAdmin.health.notMatched')}</Tag>
                : '-'
            }
          },
          {
            dataIndex: 'linkCheckReason',
            title: t('shareAdmin.review.colVerdict'),
            width: 220,
            customRender: ({ text }: any) => (
              <span class="abnormal-reason" title={text || undefined}>
                {text || '-'}
              </span>
            )
          },
          {
            dataIndex: 'updatedAt',
            title: t('shareAdmin.col.updatedAt'),
            width: 160,
            customRender: ({ text }: any) => formatDate(text) || '-'
          },
          {
            dataIndex: 'actions',
            title: t('shareAdmin.col.actions'),
            width: 80,
            customRender: ({ record }: any) => (
              <a href={`#/share/detail/${record.id}`} target="_blank" rel="noopener">
                {t('shareAdmin.action.detail')}
              </a>
            )
          }
        ]
      })
    } as any)

    // 组件别名（JSX 大写开头规范；useSearchTable 返回的 Table 为组件对象）
    const TrendTable = trendTable.Table
    const AbnormalTable = abnormalTable.Table

    return () => (
      <div class="share-health-page">
        {renderLatest()}
        <Segmented
          value={activeTab.value}
          onUpdate:value={(val) => {
            // Segmented options 仅含 trend/abnormal 两值，运行时必命中其一（零行为变化）
            if (val === 'trend' || val === 'abnormal') activeTab.value = val
          }}
          options={[
            { label: t('shareAdmin.health.tabTrend'), value: 'trend' },
            { label: t('shareAdmin.health.tabAbnormal'), value: 'abnormal' }
          ]}
          class="share-health-tabs"
        />
        {activeTab.value === 'trend' ? (
          <TrendTable />
        ) : (
          <div class="share-health-abnormal-panel">
            <div class="share-health-abnormal-toolbar">
              <Segmented
                value={abnormalType.value}
                onUpdate:value={(val) => {
                  // 用 options 反查收窄 SegmentedValue → AbnormalType；options 恒含 val，运行时必命中
                  const next = ABNORMAL_TYPE_OPTIONS.find((opt) => opt.value === val)?.value
                  if (next === undefined) return
                  abnormalType.value = next
                  abnormalTable.refresh()
                }}
                options={ABNORMAL_TYPE_OPTIONS.map(opt => ({
                  label: t(opt.labelKey),
                  value: opt.value,
                }))}
              />
              {abnormalType.value === 'noFid' && (
                <Button
                  type="primary"
                  size="small"
                  loading={fidBackfilling.value}
                  onClick={triggerFidBackfill}
                >
                  {t('shareAdmin.health.fidBtn')}
                </Button>
              )}
            </div>
            <AbnormalTable />
          </div>
        )}
      </div>
    )
  }
})

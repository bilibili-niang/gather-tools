/**
 * 网盘资源爬取页 catalog + registry（2026-11-19 json-render 重构）
 *
 * 页面渲染改为 json-render 声明式 spec 驱动（@pkg/json-render），对齐 market/watch 先例：
 * - catalog：声明 Workspace / TaskListPanel / TaskItem / ProgressPanel / ResourceListPanel 五组件
 * - registry：h() 函数实现，复用 @pkg/ui（Tag/Pagination/Empty/Spin）+ 包内 jr-* 通用皮肤类
 * - buildPanCrawlSpec：数据 → spec JSON（见同目录 spec.ts）
 *
 * 交互边界（emit 不携带载荷，action params 只能是 spec 静态值）：
 * - 任务选中：taskId 在 spec 构建期已知 → on.press 静态 params 直传
 * - 分页翻页：目标页码运行期才知道 → 面板只发 pagePrev/pageNext 方向事件，
 *   handler 从 store 当前页 ± 1 推算目标页（store 页码成功后才回写，连点安全）
 * - 创建任务 Drawer：强表单交互，保留原生实现（不强塞 spec）
 */
import { h } from 'vue'
import { defineCatalog, defineRegistry, schema, z } from '@pkg/json-render'
import { Tag, Pagination, Empty, Spin } from '@pkg/ui'
import { bridgeT } from '@pkg/utils'
import { CRAWL_STATUS_TAG_LABEL } from '@/constants/crawl'

// ============ catalog：组件与 action 契约 ============

export const panCrawlCatalog = defineCatalog(schema, {
  components: {
    /** 双栏工作区容器（栅格布局由 registry 样式实现） */
    Workspace: {
      props: z.object({}),
      slots: ['tasks', 'detail'],
      description: 'Left panel: task list; Right panel: progress & results',
    },
    /** 左栏任务记录面板（含分页与空态） */
    TaskListPanel: {
      props: z.object({
        total: z.number(),
        current: z.number(),
        size: z.number(),
        loading: z.boolean(),
      }),
      slots: ['default'],
      description: 'Task list panel: counter + task items + pagination (prev/next events)',
    },
    /** 单个任务行 */
    TaskItem: {
      props: z.object({
        taskId: z.string(),
        title: z.string(),
        createdAt: z.string(),
        /** 提取资源数 */
        extractedCount: z.number(),
        /** 新增入库数 */
        importedCount: z.number(),
        /** 任务状态 key（pending/running/success/failed/canceled） */
        status: z.string(),
        /** 是否当前选中 */
        active: z.boolean(),
      }),
      description: '任务列表行：标题+状态标签 / 时间+提取·新增计数，点击选中',
    },
    /** 右上任务进度面板 */
    ProgressPanel: {
      props: z.object({
        /** 是否已选中任务（false = 空态提示） */
        hasTask: z.boolean(),
        /** 已选中但进度尚未返回（避免闪现空态） */
        progressLoading: z.boolean(),
        title: z.string(),
        createdAt: z.string().nullable(),
        status: z.string(),
        /** 已处理关键词 */
        processedKeywords: z.number(),
        /** 关键词总数（0 = 不显示进度条） */
        totalKeywords: z.number(),
        /** 百分比 0~100 */
        percent: z.number(),
        importedCount: z.number(),
        extractedCount: z.number(),
        duplicateCount: z.number(),
        successCount: z.number(),
        failCount: z.number(),
        /** 任务错误信息（有值时红色展示） */
        errorMessage: z.string().nullable(),
        /** 执行中的实时更新提示 */
        runningHint: z.boolean(),
        /** 零提取但关键词全成功的调优提示 */
        zeroYieldHint: z.boolean(),
      }),
      description: '任务进度面板：标题行 + 进度条 + 统计条 + 错误/提示语',
    },
    /** 右下爬取结果面板 */
    ResourceListPanel: {
      props: z.object({
        /** 是否已选中任务（区分「未选」与「无结果」两种空态） */
        selected: z.boolean(),
        total: z.number(),
        current: z.number(),
        size: z.number(),
        loading: z.boolean(),
        /** 空态文案（透出去重语义） */
        emptyText: z.string().nullable(),
        rows: z.array(z.object({
          id: z.string(),
          title: z.string(),
          searchQuery: z.string().nullable(),
          platformLabel: z.string(),
          platformColor: z.string(),
          url: z.string(),
        })),
      }),
      description: '爬取结果面板：资源行列表 + 平台标签 + 外链 + 分页（prev/next 方向事件）',
    },
  },
  actions: {
    /** 选中任务（taskId 为 spec 构建期静态值） */
    selectTask: { description: '选中任务查看进度与结果', params: z.object({ taskId: z.string() }) },
    /** 任务列表上一页（handler 从 store 当前页推算目标页） */
    taskPagerPrev: { description: '任务列表上一页', params: z.object({}) },
    /** 任务列表下一页 */
    taskPagerNext: { description: '任务列表下一页', params: z.object({}) },
    /** 结果列表上一页 */
    resourcePagerPrev: { description: '爬取结果上一页', params: z.object({}) },
    /** 结果列表下一页 */
    resourcePagerNext: { description: '爬取结果下一页', params: z.object({}) },
  },
})

// ============ registry：组件实现 ============

/** 分页方向事件 → antd Pagination onChange 桥接（emit 不带载荷，handler 侧从 store 当前页推算目标页） */
const pagerEvents = (ctx: { on: (event: string) => { emit: () => void } }, current: number) => ({
  onChange: (page: number) => {
    if (page === current) return
    ;(page > current ? ctx.on('pageNext') : ctx.on('pagePrev')).emit()
  },
})

export const { registry: panCrawlRegistry } = defineRegistry(panCrawlCatalog, {
  components: {
    Workspace: ({ slots }) =>
      h('div', { class: 'jr-pc-workspace' }, [
        h('div', { class: 'jr-pc-workspace__tasks' }, slots.tasks?.()),
        h('div', { class: 'jr-pc-workspace__detail' }, slots.detail?.()),
      ]),

    TaskListPanel: ({ props, slots, on }) =>
      h('section', { class: 'jr-panel jr-pc-tasks' }, [
        h('div', { class: 'jr-panel__heading' }, [
          h('h3', null, bridgeT('shareAdmin.crawl.taskRecords')),
          h('p', { class: 'jr-muted' }, bridgeT('shareAdmin.crawl.taskCount', { n: props.total })),
        ]),
        props.loading
          ? h('div', { class: 'jr-loading' }, h(Spin, { size: 16 }))
          : props.total === 0
            ? h(Empty, { description: bridgeT('shareAdmin.crawl.noTasks') })
            : h('div', { class: 'jr-pc-tasks__items' }, slots.default?.()),
        props.total > props.size
          ? h(Pagination, {
              class: 'jr-pc-tasks__pagination',
              current: props.current,
              pageSize: props.size,
              total: props.total,
              size: 'small',
              simple: true,
              ...pagerEvents({ on }, props.current),
            })
          : null,
      ]),

    TaskItem: ({ props, emit }) => {
      const status = CRAWL_STATUS_TAG_LABEL[props.status] || { label: props.status, color: 'default' }
      return h(
        'button',
        {
          key: props.taskId,
          type: 'button',
          class: { 'jr-pc-task': true, 'is-active': props.active },
          onClick: () => emit('press'),
        },
        [
          h('span', { class: 'jr-pc-task__head' }, [
            h('span', { class: 'jr-pc-task__title' }, props.title),
            h(
              Tag,
              { class: { 'jr-pc-task__status': true, 'is-running': props.status === 'running' }, color: status.color },
              () => (status.labelKey ? bridgeT(status.labelKey) : status.label),
            ),
          ]),
          h('span', { class: 'jr-pc-task__meta' }, [
            h('span', null, props.createdAt),
            h('span', null, bridgeT('shareAdmin.crawl.counters', { extracted: props.extractedCount, imported: props.importedCount })),
          ]),
        ],
      )
    },

    ProgressPanel: ({ props }) => {
      // 空态：未选任务
      if (!props.hasTask) {
        return h('section', { class: 'jr-panel jr-pc-progress' }, h(Empty, { description: bridgeT('shareAdmin.crawl.selectTaskHint') }))
      }
      // 已选中但进度尚未返回：加载态，避免闪现空态
      if (props.progressLoading) {
        return h('section', { class: 'jr-panel jr-pc-progress' }, h('div', { class: 'jr-loading' }, h(Spin, { size: 16 })))
      }

      const status = CRAWL_STATUS_TAG_LABEL[props.status] || { label: props.status, color: 'default' }
      const stats = [
        { label: bridgeT('shareAdmin.crawl.statImported'), value: props.importedCount, tone: props.importedCount > 0 ? 'is-success' : '' },
        { label: bridgeT('shareAdmin.crawl.statExtracted'), value: props.extractedCount, tone: '' },
        { label: bridgeT('shareAdmin.crawl.statDedup'), value: props.duplicateCount, tone: '' },
        // 口径 = 成功执行完的关键词个数（非资源数）：全部关键词执行成功但零提取时，与「共 0 条资源」并不矛盾
        { label: bridgeT('shareAdmin.crawl.statKwOk'), value: props.successCount, tone: '' },
        { label: bridgeT('shareAdmin.crawl.statKwFail'), value: props.failCount, tone: props.failCount > 0 ? 'is-danger' : '' },
      ]
      return h('section', { class: 'jr-panel jr-pc-progress' }, [
        h('div', { class: 'jr-panel__heading' }, [
          h('div', null, [
            h('h3', null, props.title),
            props.createdAt ? h('p', { class: 'jr-muted' }, bridgeT('shareAdmin.crawl.createdAt', { time: props.createdAt })) : null,
          ]),
          h(Tag, { color: status.color }, () => (status.labelKey ? bridgeT(status.labelKey) : status.label)),
        ]),
        props.totalKeywords > 0
          ? h('div', { class: 'jr-pc-progress__line' }, [
              h('progress', { class: 'jr-pc-progress__bar', max: 100, value: props.percent }),
              h('span', { class: 'jr-pc-progress__text' }, bridgeT('shareAdmin.crawl.kwProgress', { processed: props.processedKeywords, total: props.totalKeywords, percent: props.percent })),
            ])
          : null,
        h('div', { class: 'jr-pc-stats' }, stats.map(s =>
          h('div', { key: s.label, class: { 'jr-pc-stats__item': true, [s.tone]: !!s.tone } }, [
            h('span', null, s.label),
            h('strong', null, String(s.value)),
          ]),
        )),
        props.errorMessage ? h('p', { class: 'jr-pc-error' }, props.errorMessage) : null,
        !props.errorMessage && props.runningHint
    ? h('p', { class: 'jr-muted' }, bridgeT('shareAdmin.crawl.runningHint'))
    : null,
        !props.errorMessage && props.zeroYieldHint
    ? h('p', { class: 'jr-muted' }, bridgeT('shareAdmin.crawl.zeroYieldHint'))
    : null,
      ])
    },

    ResourceListPanel: ({ props, on }) =>
      h('section', { class: 'jr-panel jr-pc-resources' }, [
        h('div', { class: 'jr-panel__heading' }, [
          h('h3', null, bridgeT('shareAdmin.crawl.results')),
          h('p', { class: 'jr-muted' },
    props.selected
      ? bridgeT('shareAdmin.crawl.resultsTotal', { n: props.total })
      : bridgeT('shareAdmin.crawl.resultsPick')),
        ]),
        props.loading
          ? h('div', { class: 'jr-loading' }, h(Spin, { size: 16 }))
          : !props.selected || props.rows.length === 0
            ? h(Empty, {
        description: !props.selected
          ? bridgeT('shareAdmin.crawl.selectTaskResult')
          : props.emptyText ?? bridgeT('shareAdmin.crawl.emptyResult'),
      })
            : h('div', { class: 'jr-pc-res-list' }, props.rows.map(r =>
                h('article', { key: r.id, class: 'jr-pc-res' }, [
                  h('div', { class: 'jr-pc-res__main' }, [
                    h('strong', null, r.title),
                    r.searchQuery ? h('span', null, bridgeT('shareAdmin.crawl.searchQuery', { q: r.searchQuery })) : null,
                  ]),
                  h(Tag, { color: r.platformColor || 'default' }, () => r.platformLabel),
                  h('a', { href: r.url, target: '_blank', rel: 'noreferrer' }, bridgeT('shareAdmin.crawl.openLink')),
                ]),
              )),
        props.selected && props.total > props.size
          ? h(Pagination, {
              class: 'jr-pc-res__pagination',
              current: props.current,
              pageSize: props.size,
              total: props.total,
              size: 'small',
              simple: true,
              ...pagerEvents({ on }, props.current),
            })
          : null,
      ]),
  },
  // action stub：真实 handler 由页面经 JSONUIProvider handlers 注入（ActionProvider 上下文）
  actions: {
    selectTask: async () => {},
    taskPagerPrev: async () => {},
    taskPagerNext: async () => {},
    resourcePagerPrev: async () => {},
    resourcePagerNext: async () => {},
  },
})

import { defineComponent, ref, computed, watch, nextTick, onMounted, onBeforeUnmount, Teleport } from 'vue'
import { useResumeStore } from '@pkg/resume'
import { Icon, Modal, message } from '@pkg/ui'
import { MarkdownRender } from '@pkg/markdown'
import type { MarkdownConfig } from '@pkg/resume'

const renderText = (txt?: string) => {
  const t = String(txt || '').trim()
  if (!t) return null
  const lines = t.split(/\r?\n/).filter(Boolean)
  return <div class="text">{lines.map((l, i) => <div key={i}>{l}</div>)}</div>
}

/** profile 是否有可渲染内容 (与 BasicInfo 判定同源: 空 profile 不进分页流, 保证量高对齐) */
const hasProfileContent = (p: any) =>
  !!(p?.name || p?.phone || p?.email || p?.location || p?.summary || p?.avatar)

// 合并 Markdown 配置：章节级别配置优先于全局配置
const mergeMarkdownConfig = (globalConfig: MarkdownConfig, itemStyle?: Partial<MarkdownConfig>): MarkdownConfig => {
  if (!itemStyle) return globalConfig

  return {
    ...globalConfig,
    ...itemStyle,
    padding: {
      ...globalConfig.padding,
      ...itemStyle.padding
    },
    heading: {
      h1: { ...globalConfig.heading.h1, ...itemStyle.heading?.h1 },
      h2: { ...globalConfig.heading.h2, ...itemStyle.heading?.h2 },
      h3: { ...globalConfig.heading.h3, ...itemStyle.heading?.h3 },
      h4: { ...globalConfig.heading.h4, ...itemStyle.heading?.h4 }
    },
    list: {
      ...globalConfig.list,
      ...itemStyle.list
    },
    code: {
      ...globalConfig.code,
      ...itemStyle.code
    },
    blockquote: {
      ...globalConfig.blockquote,
      ...itemStyle.blockquote
    },
    link: {
      ...globalConfig.link,
      ...itemStyle.link
    },
    hr: {
      ...globalConfig.hr,
      ...itemStyle.hr
    }
  }
}

const BasicInfo = (p: any, markdownConfig: any) => {
  if (!hasProfileContent(p)) return null
  const isMarkdown = p.summaryRenderMode === 'markdown';
  return (
    <div class="widget widget-basic-info">
      <div class="avatar">{p.avatar && <img src={p.avatar} alt="" />}</div>
      <div>
        {p.name && <div class="title">{p.name}</div>}
        <div class="meta">{[p.phone, p.email, p.location].filter(Boolean).join(' / ')}</div>
        {isMarkdown && markdownConfig ? (
          <MarkdownRender content={p.summary || ''} config={markdownConfig} />
        ) : (
          renderText(p.summary)
        )}
      </div>
    </div>
  )
}
const Summary = (p: any, markdownConfig: any) => {
  const isMarkdown = p.renderMode === 'markdown';
  return (
    <div class="widget widget-summary">
      <div class="section-title">个人总结</div>
      {isMarkdown && markdownConfig ? (
        <MarkdownRender content={p.text || ''} config={markdownConfig} />
      ) : (
        renderText(p.text)
      )}
    </div>
  )
}

const labelMap: Record<string, string> = {
  'basic-info': '基本信息',
  profile: '基本信息',
  summary: '个人总结',
  educations: '教育经历',
  education: '教育经历',
  experiences: '工作经历',
  work: '工作经历',
  projects: '项目经历',
  project: '项目经历',
  skills: '专业技能',
  award: '获奖',
  awards: '获奖'
}

// A4 页面常量：794×1123 px（96dpi 下的 210×297mm）
const PAGE_W = 794
const PAGE_H = 1123
// 模块组长按拖拽排序：长按 260ms 激活（与左栏 ExpandList 子项排序同款交互）
const LONG_PRESS_MS = 260

/** 分页流中的单个块（列表条目或基本信息） */
type FlowBlock = {
  moduleKey: string
  item?: any
  index: number
  data: any[]
  blockKey: string
}

export default defineComponent({
  setup() {
    const store = useResumeStore()
    const onSelect = (id: string, type: string) => store.setActiveModule(id, type)

    // ---- 分页状态：测量树离屏量高，块按容量装箱进多页 A4 ----
    const measureRef = ref<HTMLElement | null>(null)
    const pagesHostRef = ref<HTMLElement | null>(null)
    const pages = ref<{ blocks: FlowBlock[]; stretched: boolean }[]>([])

    const contentWidth = computed(() => PAGE_W - 2 * (store.themeConfig.pagePadding ?? 24))

    /** 当前内容对应的扁平块流 (测量树与 pages 同源调用, 保证等长对齐) */
    const buildFlow = (): FlowBlock[] => {
      const flow: FlowBlock[] = []
      for (const key of store.content.layout.order) {
        if (key === 'profile') {
          // 空 profile 不渲染也不进流 (2026-11-12 分页丢块修复: 否则 measure 树与 flow 错位)
          if (hasProfileContent(store.content.profile)) {
            flow.push({ moduleKey: 'profile', index: 0, data: [], blockKey: 'profile' })
          }
          continue
        }
        let data: any = store.content[key as keyof typeof store.content] as any
        if (key === 'award' && !Array.isArray(data)) {
          data = (store.content as any).awards
        }
        if (Array.isArray(data)) {
          data.forEach((item: any, i: number) =>
            flow.push({ moduleKey: key, item, index: i, data, blockKey: `${key}:${item.id}` })
          )
        }
      }
      // awards 不在布局顺序但有数据时排在末尾 (曾只拼进测量树导致画布不显示, 现统一进流)
      const awards = (store.content as any).awards
      if (!store.content.layout.order.includes('awards') && Array.isArray(awards) && awards.length) {
        awards.forEach((item: any, i: number) =>
          flow.push({ moduleKey: 'awards', item, index: i, data: awards, blockKey: `awards:${item.id}` })
        )
      }
      return flow
    }

    // ---- 主题动态值 CSS 变量注入 (模板零行内样式, 2026-11-12 行内样式治理) ----
    const rootRef = ref<HTMLElement | null>(null)
    const applyThemeVars = () => {
      const el = rootRef.value
      if (!el) return
      const t = store.themeConfig
      el.style.setProperty('--resume-block-padding', `${t.blockPadding ?? 16}px`)
      el.style.setProperty('--resume-block-gap', `${t.blockGap ?? 12}px`)
      el.style.setProperty('--resume-page-padding', `${t.pagePadding ?? 24}px`)
      el.style.setProperty('--resume-content-width', `${contentWidth.value}px`)
      el.style.setProperty('--resume-divider-width', `${t.blockDividerWidth ?? 1}px`)
      el.style.setProperty('--resume-divider-color', t.blockDividerColor || 'rgba(0, 0, 0, 0.06)')
      // 主题色 / 字体栈（2026-11-17 样式补全）：章节标题与画布/测量树同源消费，
      // 字体必须同时覆盖 .a4-measure（离屏量高），否则分页与画布字体不一致
      el.style.setProperty('--resume-primary', t.primaryColor)
      el.style.setProperty('--resume-font-family', t.fontFamily)
    }
    watch(() => JSON.stringify(store.themeConfig), applyThemeVars)
    onMounted(applyThemeVars)

    const repaginate = async () => {
      await nextTick()
      const container = measureRef.value
      if (!container) return
      const els = Array.from(container.children) as HTMLElement[]
      const flow = buildFlow()
      const blockGap = store.themeConfig.blockGap ?? 12
      const capacity = PAGE_H - 2 * (store.themeConfig.pagePadding ?? 24)
      const result: { blocks: FlowBlock[]; stretched: boolean }[] = []
      let cur: FlowBlock[] = []
      let remaining = capacity
      els.forEach((el, i) => {
        const b = flow[i]
        if (!b) return
        const h = el.offsetHeight
        if (h > capacity) {
          // 单块超页：独占一页并撑高（内容不裁切）
          if (cur.length) {
            result.push({ blocks: cur, stretched: false })
            cur = []
            remaining = capacity
          }
          result.push({ blocks: [b], stretched: true })
          return
        }
        if (h <= remaining) {
          cur.push(b)
          remaining -= h + blockGap
        } else {
          result.push({ blocks: cur, stretched: false })
          cur = [b]
          remaining = capacity - h - blockGap
        }
      })
      if (cur.length) result.push({ blocks: cur, stretched: false })
      if (!result.length) result.push({ blocks: [], stretched: false })
      pages.value = result
    }

    // 内容或主题（页边距/块间距等影响块高与容量的字段）变化 → 重新量高分页
    watch(
      () => JSON.stringify(store.content) + '|' + JSON.stringify(store.themeConfig),
      () => { repaginate() }
    )
    onMounted(() => { repaginate() })

    // 分页流中的模块顺序（去重保序），供拖拽落点高亮与写回换算
    const flowModules = computed(() => {
      const keys: string[] = []
      pages.value.forEach(pg => pg.blocks.forEach(b => {
        if (!keys.includes(b.moduleKey)) keys.push(b.moduleKey)
      }))
      return keys
    })

    // ---- 模块长按拖拽（跨页）：被拖模块移出流，幽灵跟手，插入位高亮 ----
    const dragModule = ref('')
    const dropSlot = ref(-1)

    /** 拖拽插入位所在的模块键（该模块首块顶部显示插入线） */
    const dropTargetKey = computed(() => (dropSlot.value >= 0 ? flowModules.value[dropSlot.value] : ''))

    const ghostX = ref(0)
    const ghostY = ref(0)
    // 幽灵位置走 CSS 变量 (Teleport 到 body, 变量写在幽灵节点自身)
    const ghostRef = ref<HTMLElement | null>(null)
    const applyGhostPos = () => {
      const el = ghostRef.value
      if (!el) return
      el.style.setProperty('--resume-ghost-x', `${ghostX.value}px`)
      el.style.setProperty('--resume-ghost-y', `${ghostY.value}px`)
    }
    watch([ghostX, ghostY, dragModule], async () => {
      await nextTick()
      applyGhostPos()
    })
    let pressTimer: ReturnType<typeof setTimeout> | null = null
    let dragActive = false
    let suppressClick = false
    let startClientY = 0
    let flowModuleRects: { key: string; top: number; bottom: number }[] = []

    const refreshFlowRects = () => {
      const blocks = Array.from(pagesHostRef.value?.querySelectorAll('[data-module-key]') || []) as HTMLElement[]
      const map: Record<string, { top: number; bottom: number }> = {}
      blocks.forEach(el => {
        const k = el.dataset.moduleKey as string
        const r = el.getBoundingClientRect()
        if (!map[k]) map[k] = { top: r.top, bottom: r.bottom }
        else map[k].bottom = r.bottom
      })
      flowModuleRects = Object.entries(map).map(([key, v]) => ({ key, ...v }))
    }

    const slotFor = (clientY: number): number => {
      let slot = flowModuleRects.length
      for (let i = 0; i < flowModuleRects.length; i++) {
        const mid = flowModuleRects[i].top + (flowModuleRects[i].bottom - flowModuleRects[i].top) / 2
        if (clientY < mid) { slot = i; break }
      }
      return slot
    }

    const endDrag = (fire: boolean) => {
      const key = dragModule.value
      const slot = dropSlot.value
      dragActive = false
      dragModule.value = ''
      dropSlot.value = -1
      document.body.style.userSelect = ''
      if (pressTimer) {
        clearTimeout(pressTimer)
        pressTimer = null
      }
      if (fire) {
        suppressClick = true
        setTimeout(() => { suppressClick = false }, 0)
      }
      if (!fire || !key || slot < 0) {
        repaginate()
        return
      }
      const order = store.content.layout.order.filter(k => k !== key)
      order.splice(Math.min(slot, order.length), 0, key)
      store.updateLayoutOrder(order)
      repaginate()
    }

    const onPageClickCapture = (e: MouseEvent) => {
      if (!suppressClick) return
      e.stopPropagation()
      e.preventDefault()
      suppressClick = false
    }

    const onBlockPointerDown = (e: PointerEvent, moduleKey: string) => {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('.ctrl-btn')) return
      if (flowModules.value.length < 2) return

      startClientY = e.clientY
      pressTimer = setTimeout(async () => {
        dragActive = true
        dragModule.value = moduleKey
        dropSlot.value = flowModules.value.indexOf(moduleKey)
        document.body.style.userSelect = 'none'
        ghostX.value = e.clientX + 14
        ghostY.value = e.clientY + 10
        await repaginate()
        refreshFlowRects()
        try {
          (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
        } catch { /* 部分环境无 capture，降级 window 监听已覆盖 */ }
      }, LONG_PRESS_MS)

      const onMove = (ev: PointerEvent) => {
        if (!dragActive) return
        ev.preventDefault()
        ghostX.value = ev.clientX + 14
        ghostY.value = ev.clientY + 10
        const slot = slotFor(ev.clientY)
        if (slot !== dropSlot.value) dropSlot.value = slot
      }
      const onUp = () => {
        const wasDragging = dragActive
        if (pressTimer) {
          clearTimeout(pressTimer)
          pressTimer = null
        }
        if (wasDragging) endDrag(true)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove, { passive: false })
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    onBeforeUnmount(() => endDrag(false))

    // 创建 registry，在 setup 内部以便访问 store
    const registry: Record<string, (p: any, layout?: string, showTitle?: boolean) => any> = {
      'basic-info': (p: any) => BasicInfo(p, store.themeConfig.markdownConfig),
      summary: (p: any) => Summary(p, store.themeConfig.markdownConfig),
      education: (p, layout, showTitle = true) => {
        const isMarkdown = p.renderMode === 'markdown';
        const config = mergeMarkdownConfig(store.themeConfig.markdownConfig, p.markdownStyle);
        return (
          <div class={['widget', 'widget-education', layout === 'horizontal' && 'layout-horizontal']}>
            {showTitle && <div class="section-title">教育经历</div>}
            <div class="education-content">
              <div class="meta">{[p.school, p.major, p.degree].filter(Boolean).join(' | ')}</div>
              <div class="meta">{[p.startDate, p.endDate].filter(Boolean).join(' - ')}</div>
              {isMarkdown ? (
                <MarkdownRender
                  content={p.description || ''}
                  config={config}
                />
              ) : (
                renderText(p.description)
              )}
            </div>
          </div>
        )
      },
      work: (p, _layout, showTitle = true) => {
        const isMarkdown = p.renderMode === 'markdown';
        const config = mergeMarkdownConfig(store.themeConfig.markdownConfig, p.markdownStyle);
        return (
          <div class="widget widget-work">
            {showTitle && <div class="section-title">工作经历</div>}
            <div class="meta">{[p.company, p.position].filter(Boolean).join(' | ')}</div>
            <div class="meta">{[p.startDate, p.endDate].filter(Boolean).join(' - ')}</div>
            {isMarkdown ? (
              <MarkdownRender
                content={p.description || ''}
                config={config}
              />
            ) : (
              renderText(p.description)
            )}
          </div>
        )
      },
      project: (p, _layout, showTitle = true) => {
        const isMarkdown = p.renderMode === 'markdown';
        const config = mergeMarkdownConfig(store.themeConfig.markdownConfig, p.markdownStyle);
        return (
          <div class="widget widget-project">
            {showTitle && <div class="section-title">项目经历</div>}
            <div class="meta">{[p.name, p.role].filter(Boolean).join(' | ')}</div>
            <div class="meta">{[p.startDate, p.endDate].filter(Boolean).join(' - ')}</div>
            {isMarkdown ? (
              <MarkdownRender
                content={p.description || ''}
                config={config}
              />
            ) : (
              renderText(p.description)
            )}
          </div>
        )
      },
      skills: (p, _layout, showTitle = true) => {
        const isMarkdown = p.renderMode === 'markdown';
        const config = mergeMarkdownConfig(store.themeConfig.markdownConfig, p.markdownStyle);
        return (
          <div class="widget widget-skills">
            {showTitle && <div class="section-title">专业技能</div>}
            {isMarkdown ? (
              <MarkdownRender
                content={p.name || ''}
                config={config}
              />
            ) : (
              <div class="text">{p.name}</div>
            )}
          </div>
        )
      },
      award: (p, _layout, showTitle = true) => {
        const isMarkdown = p.renderMode === 'markdown';
        return (
          <div class="widget widget-award">
            {showTitle && <div class="section-title">获奖</div>}
            <div class="meta">{[p.name, p.level].filter(Boolean).join(' | ')}</div>
            <div class="meta">{[p.org, p.date].filter(Boolean).join(' / ')}</div>
            {isMarkdown ? (
              <MarkdownRender
                content={p.detail || ''}
                config={store.themeConfig.markdownConfig}
              />
            ) : (
              renderText(p.detail)
            )}
          </div>
        )
      }
    }

    // 删除条目二次确认 (2026-11-12 UX: 防单击误删, 确认文案含条目名)
    const itemLabel = (item: any) =>
      item?.name || item?.school || item?.company || '该条目'
    const confirmRemoveItem = (listKey: string, item: any) => {
      Modal.confirm({
        title: '是否确认删除',
        maskClosable: false,
        autoFocusButton: 'cancel',
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        content: <>确定要删除 <span class="color-warn">{itemLabel(item)}</span> 吗？</>,
        onOk: () => {
          store.removeListItem(listKey as any, item.id)
          message.success('已删除')
        }
      })
    }

    const renderBlockControls = (listKey: string, item: any, data: any[]) => (
      <div class="a4-block-controls" onClick={(e) => e.stopPropagation()}>
        <div class="ctrl-btn delete" onClick={() => confirmRemoveItem(listKey, item)}><Icon name="delete" /></div>
        <div class="ctrl-btn" onClick={() => {
          // 键不在布局顺序时（兜底获奖组）先收编再移动
          if (!store.content.layout.order.includes(listKey)) {
            store.updateLayoutOrder([...store.content.layout.order, listKey])
          }
          if (Array.isArray(data) && data.length <= 1) {
            store.moveModule(listKey, 'up')
          } else {
            store.moveListItem(listKey as any, item.id, 'up')
          }
        }}><Icon name="arrow-up" /></div>
        <div class="ctrl-btn" onClick={() => {
          if (!store.content.layout.order.includes(listKey)) {
            store.updateLayoutOrder([...store.content.layout.order, listKey])
          }
          if (Array.isArray(data) && data.length <= 1) {
            store.moveModule(listKey, 'down')
          } else {
            store.moveListItem(listKey as any, item.id, 'down')
          }
        }}><Icon name="arrow-down" /></div>
      </div>
    )

    /** 分页流单块渲染（基本信息或列表条目）；showTitle 仅模块首条 */
    const renderFlowBlock = (b: FlowBlock) => {
      if (b.moduleKey === 'profile') {
        const p: any = store.content.profile
        const node = registry['basic-info']?.(p)
        if (!node) return null
        return (
          <div
            key={b.blockKey}
            class={[
              'a4-block',
              store.activeModuleId === 'profile' && 'is-active',
              dropTargetKey.value === 'profile' && 'drop-before'
            ]}
            data-module-key="profile"
            onPointerdown={(e: PointerEvent) => onBlockPointerDown(e, 'profile')}
            onClick={(e) => { e.stopPropagation(); onSelect('profile', 'profile') }}
          >
            {node}
            {store.themeConfig.blockDividerEnabled !== false && (
              <div class="block-divider" />
            )}
          </div>
        )
      }

      const typeMap: Record<string, string> = {
        educations: 'education',
        experiences: 'work',
        projects: 'project',
        awards: 'award',
        award: 'award',
        skills: 'skills'
      }
      const itemType = typeMap[b.moduleKey] || b.moduleKey
      const item = b.item
      return (
        <div
          key={b.blockKey}
          class={[
            'a4-block',
            store.activeModuleId === item.id && 'is-active',
            dropTargetKey.value === b.moduleKey && b.index === 0 && 'drop-before'
          ]}
          data-module-key={b.moduleKey}
          onPointerdown={(e: PointerEvent) => onBlockPointerDown(e, b.moduleKey)}
          onClick={(e) => { e.stopPropagation(); onSelect(item.id, itemType) }}
        >
          {registry[itemType]?.(item, itemType === 'education' ? store.themeConfig.educationLayout : undefined, b.index === 0) || null}
          {store.themeConfig.blockDividerEnabled !== false && b.index === b.data.length - 1 && (
            <div class="block-divider" />
          )}
          {store.activeModuleId === item.id && renderBlockControls(b.moduleKey, item, b.data)}
        </div>
      )
    }

    return () => {
      const flow = buildFlow()
      const dragCount = flow.filter(b => b.moduleKey === dragModule.value).length

      return (
        <div
          ref={(el) => (rootRef.value = el as HTMLElement)}
          class={`resume-template-${store.themeConfig.templateId || 'modern'}`}
        >
          {/* 隐藏测量树：与分页树同宽渲染全部块，供量高分页 */}
          <div
            class="a4-measure"
            ref={(el) => (measureRef.value = el as HTMLElement)}
          >
            {flow.map(b => renderFlowBlock(b))}
          </div>
          <div class="a4-pages" ref={(el) => (pagesHostRef.value = el as HTMLElement)}>
            {pages.value.map((pg, pi) => (
              <div
                class={['a4-page', pg.stretched && 'is-stretched']}
                key={pi}
              >
                {pg.blocks.map(b => renderFlowBlock(b))}
              </div>
            ))}
          </div>
          {dragModule.value && (
            <Teleport to="body">
              <div class="canvas-drag-ghost" ref={(el) => (ghostRef.value = el as HTMLElement)}>
                {labelMap[dragModule.value] || dragModule.value}{dragCount > 1 ? `（${dragCount} 项）` : ''}
              </div>
            </Teleport>
          )}
        </div>
      )
    }
  }
})

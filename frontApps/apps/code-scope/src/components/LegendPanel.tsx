import './legend.scss'
import { computed, defineComponent, ref } from 'vue'
import { graphColors } from '../graphColors'
import { resolvedTheme } from '../theme'

/**
 * F9 图例面板（注册表驱动，文案铁律：禁止内联，必须引用注册表）。
 * 常驻可折叠，展示图节点/问题档位颜色语义与术语简释；
 * 色块与 G6 实际用色同源（graphColors，随明暗主题切换）。
 */
export default defineComponent({
  name: 'LegendPanel',
  setup() {
    const collapsed = ref(false)

    const legend = computed(() => {
      const c = graphColors(resolvedTheme.value)
      return [
        { id: 'reachable', label: '可达文件', color: c.reachable },
        { id: 'unreachable', label: '未引用（不可达）', color: c.unreachable },
        { id: 'dynamic', label: '疑似（有动态引用）', color: c.dynamicSuspect },
        { id: 'cycle', label: '循环依赖边', color: c.cycleEdge },
      ]
    })

    const terms = [
      { id: 'entry', term: '入口', brief: 'package.json main/bin 或惯例入口文件，可达性分析起点' },
      { id: 'reachability', term: '可达性', brief: '从入口出发沿静态引用边能到达即“可达”，反之判定未引用' },
      { id: 'dynamic-ref', term: '动态引用', brief: '变量 import() 等静态分析无法确定的引用，命中时降级为疑似' },
      { id: 'cycle', term: '循环依赖', brief: '文件互相引用成环，建议从被引用最多的文件先解环' },
      { id: 'clone', term: '重复代码', brief: '跨文件 ≥8 行高度相似（相似度 ≥85%）的代码块对' },
      { id: 'dep-health', term: '依赖健康', brief: 'package.json 声明与实际引用的差异：未使用 / 缺失' },
      { id: 'whitelist', term: '白名单', brief: '加入白名单的问题默认隐藏，可在「全部」中查看' },
    ]

    return () => (
      <div class="legend">
        <button class="legend__toggle" onClick={() => (collapsed.value = !collapsed.value)}>
          {collapsed.value ? '图例 ▸' : '图例 ▾'}
        </button>
        {!collapsed.value && (
          <div class="legend__body">
            <div class="legend__section">
              {legend.value.map((item) => (
                <span key={item.id} class="legend__item">
                  {/* 动态语义色经 CSS 变量下发，样式本体留在 scss */}
                  <em class="legend__swatch" style={{ '--swatch-color': item.color }} />
                  {item.label}
                </span>
              ))}
            </div>
            <dl class="legend__terms">
              {terms.map((term) => (
                <div key={term.id} class="legend__term">
                  <dt>{term.term}</dt>
                  <dd>{term.brief}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    )
  },
})

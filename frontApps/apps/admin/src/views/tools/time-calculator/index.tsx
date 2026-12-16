import { defineComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Tabs, TabPane } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import DiffTab from './components/DiffTab/index'
import OffsetTab from './components/OffsetTab/index'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '时间计算器',
  description:
    '计算两个时间之间的间隔（含工作日、周末与中国法定节假日统计），或在指定时间上加减一段时间，支持天、小时、分钟、秒等单位。',
  keywords: ['时间计算器', '时间间隔', '工作日', '法定节假日', '时间加减', '日期计算'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 时间计算器（需求文档 §4.2~4.3 / FR-B / FR-C，W1 首个入驻工具）。
 * Tab 状态进 URL（FR-A7）；两个 Tab 各自管理输入并输入即算。
 */
export default defineComponent({
  name: 'ToolsTimeCalculator',
  setup() {
    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()
    const active = ref(route.query.tab === 'offset' ? 'offset' : 'diff')

    watch(active, (v) => {
      router.replace({ query: { ...route.query, tab: v } }).catch(() => {})
    })

    // 外部导航（分享链接/浏览器前进后退）同步页签；写回值相同不会成环
    watch(
      () => route.query.tab,
      (v) => {
        const next = v === 'offset' ? 'offset' : 'diff'
        if (next !== active.value) active.value = next
      }
    )

    return () => (
      <ToolPageShell title={t('tools.item.time-calculator.title')} description={t('tools.item.time-calculator.desc')}>
        <Tabs v-model:activeKey={active.value} class="time-calc__tabs">
          <TabPane key="diff" tab={t('tools.ui.timeTabDiff')}>
            <DiffTab />
          </TabPane>
          <TabPane key="offset" tab={t('tools.ui.timeTabOffset')}>
            <OffsetTab />
          </TabPane>
        </Tabs>
      </ToolPageShell>
    )
  }
})

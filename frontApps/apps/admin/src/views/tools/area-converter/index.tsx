import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import UnitConverterPane from '../components/UnitConverterPane/index'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '面积转换器',
  description: '平方米、公顷、亩、英亩、平方英尺等面积单位在线互换，输入即算。',
  keywords: ['面积转换', '面积单位', '平方米', '公顷', '亩', '英亩'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 面积转换器（W2）：UnitConverterPane 薄壳，换算内核见 utils/unitConvert.ts */
export default defineComponent({
  name: 'ToolsAreaConverter',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.area-converter.title')} description={t('tools.item.area-converter.desc')}>
        <UnitConverterPane groupKey="area" />
      </ToolPageShell>
    )
  }
})

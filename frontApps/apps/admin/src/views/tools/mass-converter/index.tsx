import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import UnitConverterPane from '../components/UnitConverterPane/index'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '质量转换器',
  description: '千克、克、磅、盎司、市斤等质量单位在线互换，输入即算。',
  keywords: ['质量转换', '重量转换', '千克', '磅', '盎司', '斤'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 质量转换器（W2）：UnitConverterPane 薄壳，换算内核见 utils/unitConvert.ts */
export default defineComponent({
  name: 'ToolsMassConverter',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.mass-converter.title')} description={t('tools.item.mass-converter.desc')}>
        <UnitConverterPane groupKey="mass" />
      </ToolPageShell>
    )
  }
})

import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import UnitConverterPane from '../components/UnitConverterPane/index'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '长度转换器',
  description: '米、千米、英寸、英尺、海里、市尺等长度单位在线互换，输入即算。',
  keywords: ['长度转换', '长度单位', '米', '英尺', '英寸', '海里'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 长度转换器（W2）：UnitConverterPane 薄壳，换算内核见 utils/unitConvert.ts */
export default defineComponent({
  name: 'ToolsLengthConverter',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.length-converter.title')} description={t('tools.item.length-converter.desc')}>
        <UnitConverterPane groupKey="length" />
      </ToolPageShell>
    )
  }
})

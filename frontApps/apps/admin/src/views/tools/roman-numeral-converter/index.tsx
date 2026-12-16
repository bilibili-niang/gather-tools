import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { numberToRoman, romanToNumber } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '罗马数字转换器',
  description: '阿拉伯数字与罗马数字双向转换（1~3999），复制结果。',
  keywords: ['罗马数字', '数字转换', 'roman'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'toRoman' | 'toNumber'

/** 罗马数字转换器（W2）：方向切换 + TransformPane，内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsRomanNumeralConverter',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('toRoman')

    return () => (
      <ToolPageShell title={t('tools.item.roman-numeral-converter.title')} description={t('tools.item.roman-numeral-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="toRoman">{t('tools.ui.romanToRoman')}</Radio.Button>
              <Radio.Button value="toNumber">{t('tools.ui.romanToNumber')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <TransformPane
            placeholder={
              direction.value === 'toRoman' ? t('tools.ui.romanHintToRoman') : t('tools.ui.romanHintToNumber')
            }
            transform={direction.value === 'toRoman' ? numberToRoman : romanToNumber}
                      />
        </div>
      </ToolPageShell>
    )
  }
})

import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { textToUnicodeEscape, unicodeEscapeToText } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '文本转 Unicode 编码',
  description: '文本与 \\uXXXX Unicode 转义双向转换。',
  keywords: ['unicode', '转义', '编码', '码点'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'toUnicode' | 'toText'

/** 文本 ↔ Unicode 转义（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsTextToUnicode',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('toUnicode')

    return () => (
      <ToolPageShell title={t('tools.item.text-to-unicode.title')} description={t('tools.item.text-to-unicode.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="toUnicode">{t('tools.ui.uniToUnicode')}</Radio.Button>
              <Radio.Button value="toText">{t('tools.ui.uniToText')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <TransformPane
            placeholder={
              direction.value === 'toUnicode'
                ? t('tools.ui.uniHintToUnicode')
                : t('tools.ui.uniHintToText')
            }
            transform={direction.value === 'toUnicode' ? textToUnicodeEscape : unicodeEscapeToText}
                      />
        </div>
      </ToolPageShell>
    )
  }
})

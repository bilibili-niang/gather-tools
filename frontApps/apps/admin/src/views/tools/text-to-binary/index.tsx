import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { binaryToText, textToBinary } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '文本转二进制',
  description: '文本与二进制（UTF-8 字节 8 位组）双向转换。',
  keywords: ['二进制', '文本', '转换', 'binary'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'toBinary' | 'toText'

/** 文本 ↔ 二进制（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsTextToBinary',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('toBinary')

    return () => (
      <ToolPageShell title={t('tools.item.text-to-binary.title')} description={t('tools.item.text-to-binary.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="toBinary">{t('tools.ui.binToBinary')}</Radio.Button>
              <Radio.Button value="toText">{t('tools.ui.binToText')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <TransformPane
            placeholder={
              direction.value === 'toBinary'
                ? t('tools.ui.binHintToBinary')
                : t('tools.ui.binHintToText')
            }
            transform={direction.value === 'toBinary' ? textToBinary : binaryToText}
                      />
        </div>
      </ToolPageShell>
    )
  }
})

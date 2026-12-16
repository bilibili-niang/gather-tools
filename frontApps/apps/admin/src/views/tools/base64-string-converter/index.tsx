import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { base64Decode, base64Encode } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: 'Base64 编码/解码',
  description: '字符串与 Base64 双向转换，支持中文等 Unicode 字符。',
  keywords: ['base64', '编码', '解码', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'encode' | 'decode'

/** Base64 编码/解码（W2）：方向切换 + TransformPane，内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsBase64StringConverter',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('encode')

    return () => (
      <ToolPageShell title={t('tools.item.base64-string-converter.title')} description={t('tools.item.base64-string-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="encode">{t('tools.ui.b64Encode')}</Radio.Button>
              <Radio.Button value="decode">{t('tools.ui.b64Decode')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <TransformPane
            placeholder={direction.value === 'encode' ? t('tools.ui.b64HintEncode') : t('tools.ui.b64HintDecode')}
            transform={direction.value === 'encode' ? base64Encode : base64Decode}
                      />
        </div>
      </ToolPageShell>
    )
  }
})

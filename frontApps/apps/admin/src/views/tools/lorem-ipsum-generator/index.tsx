import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { generateLorem } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '占位文字生成器',
  description: '生成 Lorem Ipsum 占位段落，段数可调，本地随机。',
  keywords: ['lorem', '占位文字', '假文', 'dummy text'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Lorem 生成器（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsLoremIpsumGenerator',
  setup() {
    const { t } = useI18n()
    const paragraphs = ref(3)
    const seed = ref(0)

    const output = computed(() => {
      void seed.value
      return generateLorem(paragraphs.value)
    })

    return () => (
      <ToolPageShell title={t('tools.item.lorem-ipsum-generator.title')} description={t('tools.item.lorem-ipsum-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.loremParagraphs')}</span>
              <InputNumber
                value={paragraphs.value}
                min={1}
                max={20}
                precision={0}
                onChange={(v: number | string | null) =>
                  (paragraphs.value = Math.min(20, Math.max(1, Math.floor(Number(v) || 1))))
                }
              />
            </div>
            <Button onClick={() => (seed.value += 1)}>{t('tools.ui.refresh')}</Button>
          </div>
          <div class="tool-plain__divider" />
          <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 8, maxRows: 20 }} />
          <div class="transform-pane__actions">
            <Button type="primary" onClick={() => copyText(output.value, t('tools.ui.copiedLorem'))}>
              {t('tools.ui.copyShort')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

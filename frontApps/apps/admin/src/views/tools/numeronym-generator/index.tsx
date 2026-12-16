import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { toNumeronym } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '单词缩写生成器',
  description: '单词转 i18n 式数字缩写（internationalization → i18n）。',
  keywords: ['缩写', 'numeronym', 'i18n', '单词'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 缩写生成器（W3）：逐行转换，内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsNumeronymGenerator',
  setup() {
    const { t } = useI18n()
    const input = ref('internationalization\nlocalization\naccessibility')

    const output = computed(() =>
      input.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => line.split(/\s+/).map(toNumeronym).join(' '))
        .join('\n')
    )

    return () => (
      <ToolPageShell title={t('tools.item.numeronym-generator.title')} description={t('tools.item.numeronym-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.numeronymInput')}</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 6, maxRows: 14 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.outputLabel')}</span>
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 6, maxRows: 14 }} />
            </div>
          </div>
          <div class="transform-pane__actions">
            <Button type="primary" disabled={!output.value} onClick={() => copyText(output.value, t('tools.ui.copiedResult'))}>
              {t('tools.ui.copyResult')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

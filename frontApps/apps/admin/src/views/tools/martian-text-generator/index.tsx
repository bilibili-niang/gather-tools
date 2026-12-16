import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { toMartian } from '../utils/chineseText'

export const routeMeta: RouteMeta = {
  title: '火星文生成器',
  description: '把简体中文转成火星文异体字（莪媞、什庅…），趣味转换。',
  keywords: ['火星文', '非主流', '异体字', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 火星文生成器（W3），内核见 utils/chineseText.ts */
export default defineComponent({
  name: 'ToolsMartianTextGenerator',
  setup() {
    const { t } = useI18n()
    const input = ref('我是谁我在哪里')

    const output = computed(() => (input.value.trim() ? toMartian(input.value) : ''))

    return () => (
      <ToolPageShell title={t('tools.item.martian-text-generator.title')} description={t('tools.item.martian-text-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.inputLabel')}</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 6, maxRows: 14 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.item.martian-text-generator.title')}</span>
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 6, maxRows: 14 }} />
            </div>
          </div>
          <div class="transform-pane__actions">
            <Button type="primary" disabled={!output.value} onClick={() => copyText(output.value, t('tools.ui.copiedMartian'))}>
              {t('tools.ui.copyResult')}
            </Button>
          </div>
          <p class="tool-plain__label">{t('tools.ui.martianNote')}</p>
        </div>
      </ToolPageShell>
    )
  }
})

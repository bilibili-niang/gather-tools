import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { decodeSafelink } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '安全链接解码器',
  description: '还原 Outlook SafeLink 等跳转链接中的真实 URL。',
  keywords: ['safelink', 'outlook', '跳转链接', '还原'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** SafeLink 解码（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsSafelinkDecoder',
  setup() {
    const { t } = useI18n()
    const input = ref('')

    const output = computed(() => (input.value.trim() ? decodeSafelink(input.value) : ''))

    return () => (
      <ToolPageShell title={t('tools.item.safelink-decoder.title')} description={t('tools.item.safelink-decoder.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.safeLinkInput')}</span>
          <Input type="textarea"
            value={input.value}
            placeholder="https://eur01.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com…"
            autoSize={{ minRows: 4, maxRows: 10 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.safeLinkOutput')}</span>
          <div class="tool-plain__result-row">
            <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 3, maxRows: 8 }} />
            <Button type="primary" disabled={!output.value} onClick={() => copyText(output.value, t('tools.ui.copiedRealUrl'))}>
              {t('tools.ui.copyShort')}
            </Button>
          </div>
          <p class="tool-plain__label">{t('tools.ui.safeLinkNote')}</p>
        </div>
      </ToolPageShell>
    )
  }
})

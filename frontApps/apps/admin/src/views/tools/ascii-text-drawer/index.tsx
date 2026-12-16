import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { renderAsciiArt } from '../utils/asciiFont'

export const routeMeta: RouteMeta = {
  title: '字符画生成器',
  description: '文本转 5 行点阵 ASCII 艺术字（A-Z、0-9 与常用符号）。',
  keywords: ['ascii', '字符画', '艺术字', 'banner'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** ASCII 艺术字（W3），字体见 utils/asciiFont.ts */
export default defineComponent({
  name: 'ToolsAsciiTextDrawer',
  setup() {
    const { t } = useI18n()
    const text = ref('ZANDIAN')
    const fillChar = ref('#')

    const art = computed(() => (text.value.trim() ? renderAsciiArt(text.value, fillChar.value || '#') : ''))

    return () => (
      <ToolPageShell title={t('tools.item.ascii-text-drawer.title')} description={t('tools.item.ascii-text-drawer.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.asciiTextLabel')}</span>
              <Input
                value={text.value}
                placeholder={t('tools.ui.asciiPlaceholder')}
                onChange={(e: { target: { value: string } }) => (text.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.asciiFillLabel')}</span>
              <Input
                value={fillChar.value}
                onChange={(e: { target: { value: string } }) => (fillChar.value = e.target.value.slice(0, 1) || '#')}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <pre class="ascii-pane__art">{art.value || '—'}</pre>
          <div class="transform-pane__actions">
            <Button type="primary" disabled={!art.value} onClick={() => copyText(art.value, t('tools.ui.copiedAscii'))}>
              {t('tools.ui.copyShort')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

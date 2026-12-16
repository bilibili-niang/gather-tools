import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { simplifiedToTraditional, traditionalToSimplified } from '../utils/chineseText'

export const routeMeta: RouteMeta = {
  title: '简繁转换',
  description: '简体中文与繁体中文互转（内置精选高频字表）。',
  keywords: ['简繁转换', '繁体', '简体', '中文'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'toTraditional' | 'toSimplified'

/** 简繁转换（W3），内核见 utils/chineseText.ts */
export default defineComponent({
  name: 'ToolsSimplifiedTraditionalConverter',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('toTraditional')
    const input = ref('攒点工具，为开发者服务')

    const output = computed(() => {
      if (!input.value.trim()) return ''
      return direction.value === 'toTraditional'
        ? simplifiedToTraditional(input.value)
        : traditionalToSimplified(input.value)
    })

    return () => (
      <ToolPageShell title={t('tools.item.simplified-traditional-converter.title')} description={t('tools.item.simplified-traditional-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="toTraditional">{t('tools.ui.simplifiedToTraditional')}</Radio.Button>
              <Radio.Button value="toSimplified">{t('tools.ui.traditionalToSimplified')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{direction.value === 'toTraditional' ? t('tools.ui.simplified') : t('tools.ui.traditional')}</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 8, maxRows: 18 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{direction.value === 'toTraditional' ? t('tools.ui.traditional') : t('tools.ui.simplified')}</span>
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 8, maxRows: 18 }} />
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

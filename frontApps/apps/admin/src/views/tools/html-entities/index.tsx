import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { escapeHtmlEntities, unescapeHtmlEntities } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: 'HTML 特殊字符转换',
  description: 'HTML 实体转义与反转义（&amp; &lt; &#x… 等），双向转换。',
  keywords: ['html', '实体', '转义', 'entity', 'escape'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Direction = 'escape' | 'unescape'

/** HTML 实体转换（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsHtmlEntities',
  setup() {
    const { t } = useI18n()
    const direction = ref<Direction>('escape')

    return () => (
      <ToolPageShell title={t('tools.item.html-entities.title')} description={t('tools.item.html-entities.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: Direction } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="escape">{t('tools.ui.htmlEscape')}</Radio.Button>
              <Radio.Button value="unescape">{t('tools.ui.htmlUnescape')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <TransformPane
            placeholder={direction.value === 'escape' ? t('tools.ui.htmlHintEscape') : t('tools.ui.htmlHintUnescape')}
            transform={direction.value === 'escape' ? escapeHtmlEntities : unescapeHtmlEntities}
                      />
        </div>
      </ToolPageShell>
    )
  }
})

import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { generateUlid } from '../utils/securityUtils'

export const routeMeta: RouteMeta = {
  title: '排序唯一标识生成器',
  description: '批量生成 ULID（时间有序唯一标识），原始 / JSON 两种输出格式。',
  keywords: ['ulid', '唯一标识', '排序 id'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type OutputFormat = 'raw' | 'json'

/** ULID 生成器（W2）：批量 + 原始/JSON 输出，内核见 utils/securityUtils.ts */
export default defineComponent({
  name: 'ToolsUlidGenerator',
  setup() {
    const { t } = useI18n()
    const format = ref<OutputFormat>('raw')
    const seed = ref(0)

    const ulids = computed<string[]>(() => {
      void seed.value
      return Array.from({ length: 5 }, () => generateUlid())
    })

    const output = computed(() => {
      if (format.value === 'json') return JSON.stringify(ulids.value, null, 2)
      return ulids.value.join('\n')
    })

    return () => (
      <ToolPageShell title={t('tools.item.ulid-generator.title')} description={t('tools.item.ulid-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={format.value}
              onChange={(e: { target: { value: OutputFormat } }) => (format.value = e.target.value)}
            >
              <Radio.Button value="raw">{t('tools.ui.ulidRaw')}</Radio.Button>
              <Radio.Button value="json">{t('tools.ui.ulidJson')}</Radio.Button>
            </Radio.Group>
            <Button onClick={() => (seed.value += 1)}>{t('tools.ui.refresh')}</Button>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__result">
            <span class="tool-plain__label">{t('tools.ui.tokenResults', { count: ulids.value.length })}</span>
            <div class="tool-plain__result-row">
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 5, maxRows: 12 }} />
              <Button type="primary" onClick={() => copyText(output.value, t('tools.ui.copiedAllUlid'))}>
                {t('tools.ui.copyAll')}
              </Button>
            </div>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

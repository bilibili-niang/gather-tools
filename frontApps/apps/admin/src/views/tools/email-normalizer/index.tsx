import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { normalizeEmails } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '邮箱整理',
  description: '批量邮箱规范化：去引号、统一分隔、去重、排序，识别非法项。',
  keywords: ['邮箱', 'email', '规范化', '去重', '整理'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 邮箱整理（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsEmailNormalizer',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：邮箱列表 + 归一化选项（小写/去重/排序）----
    const input = ref('"Zhang San" <Zhang@Example.com>, zhang@example.com; LI@Example.com')
    const toLowerCase = ref(true)
    const dedupe = ref(true)
    const sort = ref(false)

    // ---- 派生计算：邮箱提取/归一化结果 + 拼接文本 ----
    const result = computed(() =>
      normalizeEmails(input.value, {
        toLowerCase: toLowerCase.value,
        dedupe: dedupe.value,
        sort: sort.value
      })
    )

    const joined = computed(() => result.value.emails.join('\n'))

    return () => (
      <ToolPageShell title={t('tools.item.email-normalizer.title')} description={t('tools.item.email-normalizer.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.emailInput')}</span>
          <Input type="textarea"
            value={input.value}
            autoSize={{ minRows: 5, maxRows: 12 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Checkbox checked={toLowerCase.value} onChange={(e: { target: { checked: boolean } }) => (toLowerCase.value = e.target.checked)}>
              {t('tools.ui.emailLowercase')}
            </Checkbox>
            <Checkbox checked={dedupe.value} onChange={(e: { target: { checked: boolean } }) => (dedupe.value = e.target.checked)}>
              {t('tools.ui.listDedupe')}
            </Checkbox>
            <Checkbox checked={sort.value} onChange={(e: { target: { checked: boolean } }) => (sort.value = e.target.checked)}>
              {t('tools.ui.listSort')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Tag color="green">{t('tools.ui.emailValid', { count: result.value.emails.length })}</Tag>
            {result.value.invalid.length ? <Tag color="red">{t('tools.ui.emailInvalid', { count: result.value.invalid.length })}</Tag> : null}
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__result-row">
            <Input type="textarea" value={joined.value} readonly autoSize={{ minRows: 5, maxRows: 12 }} />
            <div class="tool-plain__actions">
              <Button type="primary" disabled={!joined.value} onClick={() => copyText(joined.value, t('tools.ui.copiedAllEmails'))}>
                {t('tools.ui.copyShort')}
              </Button>
              <Button onClick={() => (input.value = '')}>{t('tools.ui.emailClear')}</Button>
            </div>
          </div>
          {result.value.invalid.length ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.emailInvalidItems')}</span>
              <Input type="textarea" value={result.value.invalid.join('\n')} readonly autoSize={{ minRows: 2, maxRows: 6 }} />
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})

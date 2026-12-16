import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { maskSensitiveText } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '数据脱敏',
  description: '手机号、身份证、邮箱、银行卡批量正则打码，全程本地不上传。',
  keywords: ['脱敏', '打码', '手机号', '身份证', '隐私'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 数据脱敏（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsDataMasker',
  setup() {
    const { t } = useI18n()
    const input = ref('张三 13812345678 zhangsan@example.com\n李四 11010119900307777X 6222021234567890123')
    const phone = ref(true)
    const idCard = ref(true)
    const email = ref(true)
    const bankCard = ref(true)

    const output = computed(() =>
      maskSensitiveText(input.value, {
        phone: phone.value,
        idCard: idCard.value,
        email: email.value,
        bankCard: bankCard.value
      })
    )

    return () => (
      <ToolPageShell title={t('tools.item.data-masker.title')} description={t('tools.item.data-masker.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Checkbox checked={phone.value} onChange={(e: { target: { checked: boolean } }) => (phone.value = e.target.checked)}>
              {t('tools.ui.maskPhone')}
            </Checkbox>
            <Checkbox checked={idCard.value} onChange={(e: { target: { checked: boolean } }) => (idCard.value = e.target.checked)}>
              {t('tools.ui.maskId')}
            </Checkbox>
            <Checkbox checked={email.value} onChange={(e: { target: { checked: boolean } }) => (email.value = e.target.checked)}>
              {t('tools.ui.maskEmail')}
            </Checkbox>
            <Checkbox checked={bankCard.value} onChange={(e: { target: { checked: boolean } }) => (bankCard.value = e.target.checked)}>
              {t('tools.ui.maskBank')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.maskOriginal')}</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 8, maxRows: 18 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.maskResult')}</span>
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 8, maxRows: 18 }} />
            </div>
          </div>
          <div class="transform-pane__actions">
            <Button type="primary" onClick={() => copyText(output.value, t('tools.ui.copiedMasked'))}>
              {t('tools.ui.copyResult')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

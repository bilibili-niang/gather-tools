import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { buildBasicAuthHeader } from '../utils/jsonTools'

export const routeMeta: RouteMeta = {
  title: '登录认证信息生成',
  description: '用户名与密码生成 Basic Authorization 请求头，一键复制。',
  keywords: ['basic auth', '认证', '请求头', 'authorization'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Basic Auth 生成器（W2），内核见 utils/jsonTools.ts */
export default defineComponent({
  name: 'ToolsBasicAuthGenerator',
  setup() {
    const { t } = useI18n()
    const username = ref('')
    const password = ref('')

    const header = computed(() => {
      if (!username.value && !password.value) return ''
      return buildBasicAuthHeader(username.value, password.value)
    })

    return () => (
      <ToolPageShell title={t('tools.item.basic-auth-generator.title')} description={t('tools.item.basic-auth-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.basicUsername')}</span>
              <Input
                value={username.value}
                placeholder="username"
                onChange={(e: { target: { value: string } }) => (username.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.basicPassword')}</span>
              <Input
                value={password.value}
                placeholder="password"
                onChange={(e: { target: { value: string } }) => (password.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__result">
            <span class="tool-plain__label">{t('tools.ui.basicAuthHeader')}</span>
            <div class="tool-plain__result-row">
              <Input type="textarea" value={header.value} readonly autoSize={{ minRows: 2, maxRows: 4 }} />
              <Button type="primary" disabled={!header.value} onClick={() => copyText(header.value, t('tools.ui.copiedHeader'))}>
                {t('tools.ui.basicCopyHeader')}
              </Button>
            </div>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

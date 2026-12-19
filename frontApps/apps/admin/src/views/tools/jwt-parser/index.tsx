import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, JsonView } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { parseJwt } from '../utils/jsonTools'

export const routeMeta: RouteMeta = {
  title: '登录令牌解析',
  description: 'JWT 解码为 Header 与 Payload，本地解析不校验签名、不联网。',
  keywords: ['jwt', 'token', '解码', 'payload'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** JWT 解析器（W2），内核见 utils/jsonTools.ts */
export default defineComponent({
  name: 'ToolsJwtParser',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：待解析 JWT 令牌 ----
    const token = ref('')

    // ---- 派生计算：JWT 头部/Payload 解码 ----
    const parsed = computed(() => {
      if (!token.value.trim()) return null
      try {
        return { ok: true as const, data: parseJwt(token.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    return () => {
      // 渲染函数体内提取常量：ref.value 跨嵌套闭包（onClick 回调）不保持判别收窄，const 引用可收窄
      const result = parsed.value
      return (
      <ToolPageShell title={t('tools.item.jwt-parser.title')} description={t('tools.item.jwt-parser.desc')}>
        <div class="tool-plain__panel">
          <Input type="textarea"
            value={token.value}
            placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature"
            autoSize={{ minRows: 3, maxRows: 6 }}
            onChange={(e: { target: { value: string } }) => (token.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result ? null : result.ok ? (
            <div class="jwt-pane__sections">
              <div class="jwt-pane__section">
                <div class="jwt-pane__section-head">
                  <span class="tool-plain__label">Header</span>
                  <button
                    class="jwt-pane__copy"
                    onClick={() => copyText(JSON.stringify(result.ok ? result.data.header : null), t('tools.ui.copiedHeader'))}
                  >
                    {t('tools.ui.copyShort')}
                  </button>
                </div>
                <JsonView data={result.data.header} />
              </div>
              <div class="jwt-pane__section">
                <div class="jwt-pane__section-head">
                  <span class="tool-plain__label">Payload</span>
                  <button
                    class="jwt-pane__copy"
                    onClick={() => copyText(JSON.stringify(result.ok ? result.data.payload : null), t('tools.ui.copiedPayload'))}
                  >
                    {t('tools.ui.copyShort')}
                  </button>
                </div>
                <JsonView data={result.data.payload} />
              </div>
              <div class="jwt-pane__section">
                <span class="tool-plain__label">{t('tools.ui.jwtSignature')}</span>
                <p class="jwt-pane__signature">{result.data.signature}</p>
              </div>
            </div>
          ) : (
            <div class="transform-pane__error" role="alert">{result.message}</div>
          )}
        </div>
      </ToolPageShell>
      )
    }
  }
})

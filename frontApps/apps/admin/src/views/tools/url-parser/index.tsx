import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '网址解析',
  description: '把 URL 拆解为协议、主机名、端口、路径、查询参数等字段。',
  keywords: ['url', '解析', 'query', '参数'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface UrlRow {
  label: string
  value: string
}

/** 网址解析（W2）：new URL() 标准解析 + 查询参数逐项展开 */
export default defineComponent({
  name: 'ToolsUrlParser',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：待解析 URL ----
    const input = ref('https://user:pass@example.com:8080/path/page?name=zandian&tab=tools#section-1')

    // ---- 派生计算：URL 各组成部分解析 ----
    const parsed = computed(() => {
      if (!input.value.trim()) return { ok: true as const, rows: [] as UrlRow[] }
      try {
        const url = new URL(input.value.trim())
        const rows: UrlRow[] = [
          { label: t('tools.ui.urlProtocol'), value: url.protocol.replace(':', '') },
          { label: t('tools.ui.urlUsername'), value: url.username },
          { label: t('tools.ui.urlPassword'), value: url.password },
          { label: t('tools.ui.urlHostname'), value: url.hostname },
          { label: t('tools.ui.urlPort'), value: url.port || t('tools.ui.urlDefaultPort') },
          { label: t('tools.ui.urlHost'), value: url.host },
          { label: t('tools.ui.urlOrigin'), value: url.origin },
          { label: t('tools.ui.urlPath'), value: url.pathname },
          { label: t('tools.ui.urlQuery'), value: url.search.replace(/^\?/, '') },
          { label: t('tools.ui.urlHash'), value: url.hash.replace(/^#/, '') }
        ]
        for (const [key, value] of url.searchParams) {
          rows.push({ label: t('tools.ui.urlParam', { key }), value })
        }
        return { ok: true as const, rows }
      } catch {
        return { ok: false as const, message: t('tools.ui.urlInvalid') }
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.url-parser.title')} description={t('tools.item.url-parser.desc')}>
        <div class="tool-plain__panel">
          <Input
            value={input.value}
            placeholder="https://example.com/path?query=1"
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {parsed.value.ok ? (
            <div class="unit-pane__grid">
              {parsed.value.rows.map((row) => (
                <button
                  key={row.label}
                  class="unit-pane__row"
                  disabled={!row.value}
                  onClick={() => copyText(row.value, t('tools.ui.copiedLabel', { label: row.label }))}
                >
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value || '—'}</span>
                </button>
              ))}
            </div>
          ) : (
            <div class="transform-pane__error" role="alert">{parsed.value.message}</div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})

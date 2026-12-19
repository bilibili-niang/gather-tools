import { defineComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, Spin } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { digestWith, md5, sha224 } from '../utils/securityUtils'

export const routeMeta: RouteMeta = {
  title: '文本哈希计算',
  description: '输入文本并行输出 MD5、SHA-1、SHA-224、SHA-256、SHA-384、SHA-512 六种摘要。',
  keywords: ['hash', '哈希', 'md5', 'sha1', 'sha256', '摘要'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface HashRow {
  label: string
  value: string
}

const EMPTY_ROWS: HashRow[] = [
  { label: 'MD5', value: '' },
  { label: 'SHA-1', value: '' },
  { label: 'SHA-224', value: '' },
  { label: 'SHA-256', value: '' },
  { label: 'SHA-384', value: '' },
  { label: 'SHA-512', value: '' }
]

/**
 * 文本哈希计算（W2）：MD5/SHA-224 手写同步，SHA-1/256/384/512 走 WebCrypto。
 * 内核见 utils/securityUtils.ts。
 */
export default defineComponent({
  name: 'ToolsHashText',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：待哈希文本 + 各算法结果行 + 并发序号 ----
    const input = ref('')
    const rows = ref<HashRow[]>([...EMPTY_ROWS])
    const loading = ref(false)

    let sequence = 0
    // ---- 派生计算：监听输入并行计算各算法哈希（序号防竞态）----
    watch(input, async (text) => {
      const ticket = ++sequence
      if (!text) {
        rows.value = [...EMPTY_ROWS]
        return
      }
      loading.value = true
      try {
        const [sha1, sha256, sha384, sha512] = await Promise.all([
          digestWith('SHA-1', text),
          digestWith('SHA-256', text),
          digestWith('SHA-384', text),
          digestWith('SHA-512', text)
        ])
        if (ticket !== sequence) return // 过期结果丢弃
        rows.value = [
          { label: 'MD5', value: md5(text) },
          { label: 'SHA-1', value: sha1 },
          { label: 'SHA-224', value: sha224(text) },
          { label: 'SHA-256', value: sha256 },
          { label: 'SHA-384', value: sha384 },
          { label: 'SHA-512', value: sha512 }
        ]
      } finally {
        if (ticket === sequence) loading.value = false
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.hash-text.title')} description={t('tools.item.hash-text.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.hashInputPlaceholder')}</span>
          <Input type="textarea"
            value={input.value}
            placeholder={t('tools.ui.hashInputPlaceholder')}
            autoSize={{ minRows: 4, maxRows: 10 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <Spin spinning={loading.value}>
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <button
                  key={row.label}
                  class="unit-pane__row unit-pane__row--wide"
                  disabled={!row.value}
                  onClick={() => copyText(row.value, t('tools.ui.copiedUnit', { name: row.label }))}
                >
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value || '—'}</span>
                </button>
              ))}
            </div>
          </Spin>
        </div>
      </ToolPageShell>
    )
  }
})

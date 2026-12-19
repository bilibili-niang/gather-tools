import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '键盘按键代码查询',
  description: '按下任意键查看 key / code / keyCode 与修饰键状态。',
  keywords: ['键盘', 'keycode', '按键', 'key', 'code'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface KeyEventSnapshot {
  key: string
  code: string
  keyCode: number
  shift: boolean
  ctrl: boolean
  alt: boolean
  meta: boolean
}

/** 按键代码查询（W4）：全局 keydown 监听快照 */
export default defineComponent({
  name: 'ToolsKeycodeInfo',
  setup() {
    const { t } = useI18n()
    // ---- 监听状态：当前按键快照 + 历史记录 ----
    const snapshot = ref<KeyEventSnapshot | null>(null)
    const history = ref<KeyEventSnapshot[]>([])

    // ---- 按键监听：捕获事件快照并写入历史 + 挂载/卸载 ----
    const handler = (event: KeyboardEvent) => {
      // 页面有输入框聚焦时仍捕获（本页核心就是按键展示）
      const next: KeyEventSnapshot = {
        key: event.key,
        code: event.code,
        keyCode: event.keyCode,
        shift: event.shiftKey,
        ctrl: event.ctrlKey,
        alt: event.altKey,
        meta: event.metaKey
      }
      snapshot.value = next
      history.value = [next, ...history.value].slice(0, 12)
    }

    onMounted(() => window.addEventListener('keydown', handler))
    onBeforeUnmount(() => window.removeEventListener('keydown', handler))

    return () => (
      <ToolPageShell title={t('tools.item.keycode-info.title')} description={t('tools.item.keycode-info.desc')}>
        <div class="tool-plain__panel">
          {snapshot.value ? (
            <>
              <span class="tool-plain__label">{t('tools.ui.keycodeLast')}</span>
              <span class="tool-plain__big-number">{snapshot.value.key === ' ' ? 'Space' : snapshot.value.key}</span>
              <div class="tool-plain__divider" />
              <div class="unit-pane__grid">
                {[
                  { label: 'key', value: snapshot.value.key },
                  { label: 'code', value: snapshot.value.code },
                  { label: 'keyCode', value: String(snapshot.value.keyCode) },
                  { label: t('tools.ui.keycodeModifiers'), value: [snapshot.value.shift && 'Shift', snapshot.value.ctrl && 'Ctrl', snapshot.value.alt && 'Alt', snapshot.value.meta && 'Meta'].filter(Boolean).join(' + ') || t('tools.ui.keycodeNone') }
                ].map((row) => (
                  <button
                    key={row.label}
                    class="unit-pane__row"
                    onClick={() => copyText(row.value, `已复制 ${row.label}`)}
                  >
                    <span class="unit-pane__row-name">{row.label}</span>
                    <span class="unit-pane__row-value">{row.value}</span>
                  </button>
                ))}
              </div>
              {history.value.length > 1 ? (
                <>
                  <div class="tool-plain__divider" />
                  <span class="tool-plain__label">{t('tools.ui.keycodeHistory')}</span>
                  <div class="tool-plain__controls">
                    {history.value.slice(1).map((item, i) => (
                      <Tag key={i}>{item.key === ' ' ? 'Space' : item.key}（{item.code}）</Tag>
                    ))}
                  </div>
                </>
              ) : null}
            </>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.keycodeHint')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})

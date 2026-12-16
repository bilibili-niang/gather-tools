import { computed, defineComponent, ref } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { bestForegroundOn } from '@/utils/contrast'
import { dumpTelemetry } from '@/utils/telemetry'
import { useHistoryStore } from '@/stores/history'
import './SettingsDialog.scss'

export default defineComponent({
  name: 'SettingsDialog',
  emits: { close: () => true },
  setup(_props, { emit }) {
    const settings = useSettingsStore()

    const themes = [
      { value: 'system', label: '跟随系统' },
      { value: 'light', label: '浅色' },
      { value: 'dark', label: '深色' },
    ] as const

    const parsers = [
      { value: 'markdown-it', label: 'markdown-it（默认）' },
      { value: 'marked', label: 'marked（轻快）' },
    ] as const

    // 主题色板（主题文档 §3.2：8 预设；单色明暗共用，文字色由对比度护栏自动选）
    const ACCENTS = [
      { hex: '#4c62f5', name: '蓝紫' },
      { hex: '#2f8fdd', name: '天蓝' },
      { hex: '#1fa3a0', name: '青绿' },
      { hex: '#3a9e4d', name: '翠绿' },
      { hex: '#c28a1d', name: '琥珀' },
      { hex: '#d1701f', name: '橙' },
      { hex: '#cc4b7a', name: '玫红' },
      { hex: '#6b7280', name: '石墨' },
    ] as const

    const fonts = [
      { value: 'jetbrains', label: 'JetBrains Mono（内置）' },
      { value: 'system', label: '系统等宽字体' },
    ] as const

    const codeThemes = {
      dark: [
        { id: 'dark-plus', name: 'Dark+（内置）' },
        { id: 'one-dark-pro', name: 'One Dark Pro' },
        { id: 'github-dark', name: 'GitHub Dark' },
        { id: 'tokyo-night', name: 'Tokyo Night' },
      ],
      light: [
        { id: 'light-plus', name: 'Light+（内置）' },
        { id: 'one-light', name: 'One Light' },
        { id: 'github-light', name: 'GitHub Light' },
        { id: 'solarized-light', name: 'Solarized Light' },
      ],
    } as const

    const motions = [
      { value: 'system', label: '跟随系统减弱偏好' },
      { value: 'full', label: '总是完整动效' },
      { value: 'reduced', label: '总是减弱' },
    ] as const

    // 清空历史：双击确认式（设置页文档 §1 历史组，不用模态）
    const history = useHistoryStore()

    const accentWarning = computed(() =>
      settings.accent && !bestForegroundOn(settings.accent).passesAA
        ? '该颜色上的文字对比度不足 3:1，已自动切换文字色'
        : null,
    )
    const clearArmed = ref(false)
    let clearTimer: number | undefined

    function copyDiagnostics(): void {
      void navigator.clipboard.writeText(dumpTelemetry())
    }

    function onClearHistory(): void {
      if (!clearArmed.value) {
        clearArmed.value = true
        clearTimer = window.setTimeout(() => (clearArmed.value = false), 3000)
        return
      }
      window.clearTimeout(clearTimer)
      clearArmed.value = false
      void history.clear()
    }

    function onMaskClick(e: MouseEvent): void {
      // @click.self 语义：仅遮罩自身点击才关闭
      if (e.target === e.currentTarget) emit('close')
    }

    function selectValue(e: Event): string {
      return (e.target as HTMLSelectElement).value
    }

    return () => (
      <div class="settings-mask" onClick={onMaskClick}>
        <div class="settings-panel">
          <h2 class="panel-title">设置</h2>

          <label class="field">
            <span class="field-label">主题</span>
            <select
              value={settings.theme}
              onChange={(e) => settings.setTheme(selectValue(e) as 'system' | 'light' | 'dark')}
            >
              {themes.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <div class="field">
            <span class="field-label">主题色{accentWarning.value ? '（已自动切换文字色）' : ''}</span>
            <div class="accent-row">
              {ACCENTS.map((a) => (
                <button
                  key={a.hex}
                  class={{ 'accent-swatch': true, active: settings.accent === a.hex }}
                  title={a.name}
                  style={{ background: a.hex }}
                  onClick={() => settings.setAccent(a.hex)}
                />
              ))}
              <input
                type="color"
                class="accent-picker"
                value={settings.accent ?? '#4c62f5'}
                title="自定义取色"
                onInput={(e) => settings.setAccent((e.target as HTMLInputElement).value)}
              />
              {settings.accent && (
                <button class="accent-reset" onClick={() => settings.setAccent(null)}>
                  恢复默认
                </button>
              )}
            </div>
            {accentWarning.value && <p class="accent-warning">{accentWarning.value}</p>}
          </div>

          <label class="field">
            <span class="field-label">
              界面缩放 <b>{settings.zoom}%</b>（Ctrl+= / Ctrl+- / Ctrl+0）
            </span>
            <input
              type="range"
              min={25}
              max={200}
              step={5}
              value={settings.zoom}
              onInput={(e) => settings.setZoom(Number((e.target as HTMLInputElement).value))}
            />
          </label>

          <label class="field">
            <span class="field-label">等宽字体</span>
            <select
              value={settings.fontFamily}
              onChange={(e) => settings.setFontFamily(selectValue(e) as 'jetbrains' | 'system')}
            >
              {fonts.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>

          <label class="field row">
            <input type="checkbox" checked={settings.ligatures} onChange={() => settings.toggleLigatures()} />
            <span>代码连字</span>
          </label>

          <label class="field">
            <span class="field-label">代码主题（深色模式）</span>
            <select value={settings.codeThemeDark} onChange={(e) => settings.setCodeTheme('dark', selectValue(e))}>
              {codeThemes.dark.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label class="field">
            <span class="field-label">代码主题（浅色模式）</span>
            <select value={settings.codeThemeLight} onChange={(e) => settings.setCodeTheme('light', selectValue(e))}>
              {codeThemes.light.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>

          <label class="field">
            <span class="field-label">动效</span>
            <select
              value={settings.motion}
              onChange={(e) => settings.setMotion(selectValue(e) as 'system' | 'full' | 'reduced')}
            >
              {motions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label class="field">
            <span class="field-label">
              代码字号 <b>{settings.fontSize}px</b>
            </span>
            <input
              type="range"
              min={10}
              max={28}
              value={settings.fontSize}
              onInput={(e) => settings.setFontSize(Number((e.target as HTMLInputElement).value))}
            />
          </label>

          <label class="field row">
            <input type="checkbox" checked={settings.lineWrap} onChange={() => settings.toggleLineWrap()} />
            <span>自动换行</span>
          </label>

          <label class="field">
            <span class="field-label">Markdown 解析器（即选即效）</span>
            <select
              value={settings.markdownParser}
              onChange={(e) => settings.setMarkdownParser(selectValue(e) as 'markdown-it' | 'marked')}
            >
              {parsers.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <div class="field row danger-row">
            <button class={{ 'clear-btn': true, armed: clearArmed.value }} onClick={onClearHistory}>
              {clearArmed.value ? '再点一次确认清空全部历史' : '清空浏览历史'}
            </button>
          </div>

          <div class="field row">
            <button class="clear-btn" onClick={copyDiagnostics}>
              导出诊断数据（复制到剪贴板）
            </button>
          </div>

          <button class="done-btn" onClick={() => emit('close')}>
            完成
          </button>
        </div>
      </div>
    )
  },
})

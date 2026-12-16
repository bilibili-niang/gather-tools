import './settings-dialog.scss'
import { computed, defineComponent, onMounted, ref } from 'vue'
import { setTheme, type ThemeSetting } from '../theme'

const TABS = [
  { key: 'general', name: '通用' },
  { key: 'analyze', name: '分析选项' },
  { key: 'appearance', name: '外观' },
  { key: 'diagnostics', name: '诊断' },
  { key: 'privacy', name: '隐私与更新' },
] as const

/** 需重扫的设置键（变更后行尾橙 Tag，扫描后清除提示） */
const RESCAN_KEYS = new Set(['respectGitignore', 'customExcludeGlobs', 'customIncludeGlobs', 'concurrency'])

/**
 * E4 设置中心：P3 弹层五页签（通用/分析选项/外观/诊断/隐私与更新）。
 * 全部即时保存（无保存按钮，走 config settings scope）；需重扫项行尾橙 Tag。
 * E2：主题切换经 setTheme 即时生效（html[theme] 属性 + 全局变量联动）。
 */
export default defineComponent({
  name: 'SettingsDialog',
  props: {
    onClose: { type: Function, required: true },
    onRescanNeeded: { type: Function, required: true },
  },
  setup(props) {
    const activeTab = ref<string>('general')
    const settings = ref<Record<string, unknown>>({})
    const updateInfo = ref<UpdateCheckPayload | null>(null)
    const checking = ref(false)
    const wiping = ref(false)
    const wipeConfirm = ref('')
    const privacy = ref<PrivacyInfoPayload | null>(null)
    const resettingGuide = ref(false)
    const resettingSample = ref(false)
    const recentLogs = ref<string[]>([])
    const logLevel = ref('info')
    const netCheck = ref<{ outbound: string; note: string } | null>(null)
    const dirtyRescan = ref<Set<string>>(new Set())

    onMounted(async () => {
      const res = await window.codeScope?.config.get({ scope: 'settings' })
      settings.value = res?.values ?? {}
      privacy.value = (await window.codeScope?.privacy.info()) ?? null
      const logs = await window.codeScope?.diag.queryLogs()
      if (logs) {
        recentLogs.value = (logs.lines as Record<string, unknown>[])
          .slice(-50)
          .map((l) => `${String(l.ts ?? '').slice(11, 19)} [${String(l.level ?? 'info').toUpperCase()}] ${String(l.source ?? '')}: ${String(l.msg ?? '')}`)
      }
      logLevel.value = (settings.value.logLevel as string) ?? 'info'
      void runNetCheck()
    })

    async function runNetCheck(): Promise<void> {
      netCheck.value = (await window.codeScope?.privacy.netCheck()) ?? null
    }

    async function save(key: string, value: unknown): Promise<void> {
      settings.value = { ...settings.value, [key]: value }
      await window.codeScope?.config.set({ scope: 'settings', patch: { [key]: value } })
      if (RESCAN_KEYS.has(key)) {
        dirtyRescan.value = new Set([...dirtyRescan.value, key])
        props.onRescanNeeded?.()
      }
    }

    /** E2：主题切换即时生效（setTheme 内部写回 settings，不走 save） */
    async function changeTheme(value: string): Promise<void> {
      settings.value = { ...settings.value, theme: value }
      await setTheme(value as ThemeSetting)
    }

    async function checkUpdate(): Promise<void> {
      checking.value = true
      try {
        updateInfo.value = (await window.codeScope?.update.check()) ?? null
      } finally {
        checking.value = false
      }
    }

    /** F1 §4：跳过此版本——同版本不再提示，更新到更新版本后恢复 */
    async function skipThisVersion(): Promise<void> {
      const latest = updateInfo.value?.latestVersion
      if (!latest) return
      await window.codeScope?.update.config({ skipVersion: latest })
      updateInfo.value = null
    }

    async function openDataDir(): Promise<void> {
      if (privacy.value) await window.codeScope?.system.openPath(privacy.value.dataDir)
    }

    async function exportDiag(): Promise<void> {
      await window.codeScope?.diag.export()
    }

    async function changeLogLevel(level: string): Promise<void> {
      logLevel.value = level
      await window.codeScope?.log.setLevel({ level })
    }

    async function wipeAll(): Promise<void> {
      if (wipeConfirm.value !== 'DELETE') return
      wiping.value = true
      try {
        await window.codeScope?.privacy.wipe({ confirm: 'DELETE' })
        wipeConfirm.value = ''
      } finally {
        wiping.value = false
      }
    }

    async function openExternal(url: string): Promise<void> {
      await window.codeScope?.system.openExternal(url)
    }

    async function resetGuide(): Promise<void> {
      resettingGuide.value = true
      try {
        await window.codeScope?.guide.set({ guided: false })
      } finally {
        resettingGuide.value = false
      }
    }

    async function resetSample(): Promise<void> {
      resettingSample.value = true
      try {
        await window.codeScope?.sample.reset()
      } finally {
        resettingSample.value = false
      }
    }

    const themeValue = computed(() => (settings.value.theme as string) ?? 'system')
    const editorFontSize = computed(() => (settings.value.editorFontSize as number) ?? 12.5)
    const concurrency = computed(() => (settings.value.concurrency as number) ?? 4)
    const respectGitignore = computed(() => (settings.value.respectGitignore as boolean) ?? true)
    const autoCheckUpdate = computed(() => (settings.value.autoCheckUpdate as boolean) ?? true)
    const customExcludeGlobs = computed(() => ((settings.value.customExcludeGlobs as string[]) ?? []).join('\n'))

    async function saveGlobs(value: string): Promise<void> {
      await save('customExcludeGlobs', value.split('\n').map((l) => l.trim()).filter(Boolean))
    }

    return () => (
      <div class="settings">
        <div class="settings__head">
          <h3 class="settings__title">设置</h3>
          <button class="settings__close" onClick={() => props.onClose?.()}>
            ×
          </button>
        </div>

        <div class="settings__body">
          <nav class="settings__tabs">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                class={{ 'settings__tab': true, 'settings__tab--active': activeTab.value === tab.key }}
                onClick={() => (activeTab.value = tab.key)}
              >
                {tab.name}
              </button>
            ))}
          </nav>

          <div class="settings__panel">
            {activeTab.value === 'general' && (
              <>
                <label class="settings__row">
                  <span>并发数（1-16）</span>
                  <input
                    type="range"
                    min="1"
                    max="16"
                    value={concurrency.value}
                    onChange={(e) => save('concurrency', Number((e.target as HTMLInputElement).value))}
                  />
                  <span class="settings__value">{concurrency.value}</span>
                  {dirtyRescan.value.has('concurrency') && <span class="settings__rescan-tag">需重扫</span>}
                </label>
                <label class="settings__row">
                  <span>尊重 .gitignore</span>
                  <input
                    type="checkbox"
                    checked={respectGitignore.value}
                    onChange={(e) => save('respectGitignore', (e.target as HTMLInputElement).checked)}
                  />
                  {dirtyRescan.value.has('respectGitignore') && <span class="settings__rescan-tag">需重扫</span>}
                </label>
                <div class="settings__row">
                  <span>引导与示例</span>
                  <button class="settings__btn" disabled={resettingGuide.value} onClick={resetGuide}>
                    重置引导（下次启动重新显示）
                  </button>
                  <button class="settings__btn" disabled={resettingSample.value} onClick={resetSample}>
                    重置示例项目
                  </button>
                </div>
              </>
            )}

            {activeTab.value === 'analyze' && (
              <label class="settings__row settings__row--column">
                <span>自定义排除 Glob（每行一条）</span>
                <textarea
                  class="settings__textarea"
                  rows="5"
                  value={customExcludeGlobs.value}
                  onChange={(e) => saveGlobs((e.target as HTMLTextAreaElement).value)}
                />
                {dirtyRescan.value.has('customExcludeGlobs') && <span class="settings__rescan-tag">需重扫</span>}
              </label>
            )}

            {activeTab.value === 'appearance' && (
              <>
                <label class="settings__row">
                  <span>主题</span>
                  <select value={themeValue.value} onChange={(e) => changeTheme((e.target as HTMLSelectElement).value)}>
                    <option value="system">跟随系统</option>
                    <option value="light">浅色</option>
                    <option value="dark">深色</option>
                  </select>
                </label>
                <label class="settings__row">
                  <span>编辑器字号</span>
                  <input
                    type="range"
                    min="11"
                    max="16"
                    step="0.5"
                    value={editorFontSize.value}
                    onChange={(e) => save('editorFontSize', Number((e.target as HTMLInputElement).value))}
                  />
                  <span class="settings__value">{editorFontSize.value}</span>
                </label>
              </>
            )}

            {activeTab.value === 'diagnostics' && (
              <>
                <div class="settings__row">
                  <span>导出诊断包（脱敏，不含项目源码）</span>
                  <button class="settings__btn" onClick={exportDiag}>
                    导出
                  </button>
                </div>
                <div class="settings__row">
                  <span>打开日志目录</span>
                  <button class="settings__btn" onClick={openDataDir}>
                    打开
                  </button>
                </div>
                <div class="settings__row">
                  <span>日志级别</span>
                  <select value={logLevel.value} onChange={(e) => changeLogLevel((e.target as HTMLSelectElement).value)}>
                    <option value="error">error</option>
                    <option value="warn">warn</option>
                    <option value="info">info</option>
                    <option value="debug">debug（更详细，写入更多）</option>
                  </select>
                </div>
                <div class="settings__logs">
                  <p class="settings__section-title">最近日志（脱敏后）</p>
                  {recentLogs.value.length === 0 ? (
                    <div class="settings__muted">暂无日志</div>
                  ) : (
                    <div class="settings__log-list">
                      {recentLogs.value.map((entry, i) => (
                        <code key={i} class="settings__log-line">
                          {entry}
                        </code>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {activeTab.value === 'privacy' && (
              <>
                <div class="settings__privacy">
                  <p class="settings__section-title">数据位置</p>
                  <p class="settings__muted">{privacy.value?.dataDir ?? '读取中…'}</p>
                  <p class="settings__muted">{privacy.value?.sections.notSent}</p>
                  <button class="settings__btn" onClick={openDataDir}>
                    打开数据目录
                  </button>
                </div>
                <div class="settings__privacy">
                  <p class="settings__section-title">更新</p>
                  <label class="settings__row">
                    <span>启动时自动检查更新（可关；关闭后本应用零出网）</span>
                    <input
                      type="checkbox"
                      checked={autoCheckUpdate.value}
                      onChange={(e) => save('autoCheckUpdate', (e.target as HTMLInputElement).checked)}
                    />
                  </label>
                  <button class="settings__btn" disabled={checking.value} onClick={checkUpdate}>
                    {checking.value ? '检查中…' : '检查更新'}
                  </button>
                  {updateInfo.value && (
                    <p class="settings__muted">
                      {updateInfo.value.status === 'available'
                        ? `有新版本 v${updateInfo.value.latestVersion}`
                        : updateInfo.value.status === 'latest'
                          ? '已是最新版本'
                          : updateInfo.value.status === 'dev'
                            ? '开发模式：不检查更新'
                            : updateInfo.value.status === 'throttled'
                              ? '检查频率节流中（每周一次）'
                              : '检查失败（全静默，可稍后再试）'}
                    </p>
                  )}
                  {updateInfo.value?.status === 'available' && updateInfo.value.releaseUrl && (
                    <button class="settings__btn settings__btn--primary" onClick={() => openExternal(updateInfo.value!.releaseUrl!)}>
                      前往下载
                    </button>
                  )}
                  {updateInfo.value?.status === 'available' && (
                    <button class="settings__btn" onClick={skipThisVersion}>
                      跳过此版本
                    </button>
                  )}
                </div>
                <div class="settings__privacy">
                  <p class="settings__section-title">网络自检</p>
                  <p class={{ 'settings__muted': true, 'settings__muted--ok': netCheck.value?.outbound === 'none' }}>
                    {netCheck.value ? (netCheck.value.outbound === 'none' ? '无外联记录 ✓' : `存在外联：${netCheck.value.outbound}`) : '自检中…'}
                  </p>
                  {netCheck.value && <p class="settings__muted">{netCheck.value.note}</p>}
                  <button class="settings__btn" onClick={runNetCheck}>
                    重新自检
                  </button>
                </div>
                <div class="settings__privacy">
                  <p class="settings__section-title">清除全部本地数据</p>
                  <p class="settings__muted">输入 DELETE 确认（项目内 .codescope/ 索引不会自动删除）</p>
                  <div class="settings__wipe">
                    <input value={wipeConfirm.value} placeholder="DELETE" onInput={(e) => (wipeConfirm.value = (e.target as HTMLInputElement).value)} />
                    <button
                      class="settings__btn settings__btn--danger"
                      disabled={wipeConfirm.value !== 'DELETE' || wiping.value}
                      onClick={wipeAll}
                    >
                      {wiping.value ? '清除中…' : '清除'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    )
  },
})

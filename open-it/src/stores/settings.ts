/**
 * 设置（产品需求 §3.6：明暗主题/字体/字号/换行/MD 解析器）
 *
 * 持久化走 SQLite（经 bridge，ADR-010：Rust 启动同步可读是首帧主题注入的
 * 硬前提，localStorage 首帧前拿不到）。持久化通道为端口注入：
 * - 生产：services/bridge（configurePersistence 在 main.ts 装配）
 * - 测试：内存实现
 * 旧 localStorage key（openit.settings.v1）不迁移，契约切换自然失效。
 */

import { defineStore } from 'pinia'

export type ThemeMode = 'system' | 'light' | 'dark'
export type MarkdownParserId = 'markdown-it' | 'marked'
export type CodeFontId = 'jetbrains' | 'system'

export type MotionPreference = 'system' | 'full' | 'reduced'

export interface SettingsState {
  theme: ThemeMode
  /** 代码区字号 px */
  fontSize: number
  fontFamily: CodeFontId
  lineWrap: boolean
  markdownParser: MarkdownParserId
  /** 界面缩放 25%~200（设置页文档 §1 外观组；Ctrl+滚轮/±键同写此值） */
  zoom: number
  /** 动效偏好（主题文档 §6：默认跟随系统减弱偏好） */
  motion: MotionPreference
  /** 代码连字开关 */
  ligatures: boolean
  /** ADR-012 双槽：深色外壳下的代码区主题 */
  codeThemeDark: string
  /** ADR-012 双槽：浅色外壳下的代码区主题 */
  codeThemeLight: string
  restoreSession: boolean
  /** 自定义主题色（#RRGGBB）；null = 默认蓝紫（主题文档 §3.5 自定义取色） */
  accent: string | null
}

const DEFAULTS: SettingsState = {
  theme: 'system',
  fontSize: 13,
  fontFamily: 'jetbrains',
  lineWrap: false,
  markdownParser: 'markdown-it',
  zoom: 100,
  motion: 'system',
  ligatures: true,
  codeThemeDark: 'dark-plus',
  codeThemeLight: 'light-plus',
  restoreSession: true,
  accent: null,
}

const STORAGE_KEY = 'openit.settings.v2'

export interface SettingsPersistence {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
}

let persistence: SettingsPersistence | null = null

/** main.ts 装配期调用；未配置时 load/persist 为空操作（纯内存使用场景） */
export function configureSettingsPersistence(p: SettingsPersistence): void {
  persistence = p
}

function clampFontSize(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : DEFAULTS.fontSize
  return Math.min(28, Math.max(10, v))
}

function clampZoom(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : DEFAULTS.zoom
  return Math.min(200, Math.max(25, v))
}

function sanitize(parsed: Partial<SettingsState>): SettingsState {
  return {
    theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : DEFAULTS.theme,
    fontSize: clampFontSize(parsed.fontSize),
    fontFamily: parsed.fontFamily === 'system' ? 'system' : DEFAULTS.fontFamily,
    lineWrap: typeof parsed.lineWrap === 'boolean' ? parsed.lineWrap : DEFAULTS.lineWrap,
    markdownParser: parsed.markdownParser === 'marked' ? 'marked' : DEFAULTS.markdownParser,
    zoom: clampZoom(parsed.zoom),
    motion: parsed.motion === 'full' || parsed.motion === 'reduced' ? parsed.motion : DEFAULTS.motion,
    ligatures: typeof parsed.ligatures === 'boolean' ? parsed.ligatures : DEFAULTS.ligatures,
    codeThemeDark: typeof parsed.codeThemeDark === 'string' ? parsed.codeThemeDark : DEFAULTS.codeThemeDark,
    codeThemeLight: typeof parsed.codeThemeLight === 'string' ? parsed.codeThemeLight : DEFAULTS.codeThemeLight,
    restoreSession: typeof parsed.restoreSession === 'boolean' ? parsed.restoreSession : DEFAULTS.restoreSession,
    accent: typeof parsed.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.accent) ? parsed.accent : null,
  }
}

export const useSettingsStore = defineStore('settings', {
  state: (): SettingsState => ({ ...DEFAULTS }),

  actions: {
    /** 从持久化通道恢复；非法 JSON 视为整体无效回落默认（不做字段级兜底链） */
    async load(): Promise<void> {
      if (!persistence) return
      const raw = await persistence.get(STORAGE_KEY)
      if (raw === null) return
      try {
        this.$patch(sanitize(JSON.parse(raw) as Partial<SettingsState>))
      } catch {
        this.$patch(DEFAULTS)
      }
    },

    async persist(): Promise<void> {
      if (!persistence) return
      const s: SettingsState = {
        theme: this.theme,
        fontSize: this.fontSize,
        fontFamily: this.fontFamily,
        lineWrap: this.lineWrap,
        markdownParser: this.markdownParser,
        zoom: this.zoom,
        motion: this.motion,
        ligatures: this.ligatures,
        codeThemeDark: this.codeThemeDark,
        codeThemeLight: this.codeThemeLight,
        restoreSession: this.restoreSession,
        accent: this.accent,
      }
      await persistence.set(STORAGE_KEY, JSON.stringify(s))
    },

    setTheme(theme: ThemeMode): void {
      this.theme = theme
      void this.persist()
    },

    setFontSize(size: number): void {
      this.fontSize = clampFontSize(size)
      void this.persist()
    },

    setFontFamily(family: CodeFontId): void {
      this.fontFamily = family
      void this.persist()
    },

    toggleLineWrap(): void {
      this.lineWrap = !this.lineWrap
      void this.persist()
    },

    setMarkdownParser(id: MarkdownParserId): void {
      this.markdownParser = id
      void this.persist()
    },

    /** 缩放三键（Ctrl+= / Ctrl+- / Ctrl+0）与滑块同写此值 */
    setZoom(zoom: number): void {
      this.zoom = clampZoom(zoom)
      void this.persist()
    },

    setMotion(motion: MotionPreference): void {
      this.motion = motion
      void this.persist()
    },

    toggleLigatures(): void {
      this.ligatures = !this.ligatures
      void this.persist()
    },

    setCodeTheme(slot: 'dark' | 'light', id: string): void {
      if (slot === 'dark') this.codeThemeDark = id
      else this.codeThemeLight = id
      void this.persist()
    },

    setRestoreSession(enabled: boolean): void {
      this.restoreSession = enabled
      void this.persist()
    },

    /** 自定义取色（#RRGGBB）；null = 恢复默认 */
    setAccent(hex: string | null): void {
      this.accent = hex
      void this.persist()
    },
  },
})

import { defineStore } from 'pinia'
import { uuid } from '@pkg/core'
import { DEFAULT_FONT_STACK } from '../constants/fonts'
import type { ResumeContent, ThemeConfig, MarkdownConfig } from '../types/resume'

const defaultMarkdownConfig: MarkdownConfig = {
  padding: {
    top: 12,
    right: 0,
    bottom: 12,
    left: 0
  },
  paragraphGap: 8,
  heading: {
    h1: { fontSize: 20, fontWeight: 600, color: '#333', marginTop: 16, marginBottom: 12 },
    h2: { fontSize: 18, fontWeight: 600, color: '#333', marginTop: 14, marginBottom: 10 },
    h3: { fontSize: 16, fontWeight: 600, color: '#333', marginTop: 12, marginBottom: 8 },
    h4: { fontSize: 14, fontWeight: 600, color: '#333', marginTop: 10, marginBottom: 6 }
  },
  list: {
    indent: 20,
    itemGap: 4,
    bulletColor: '#666'
  },
  code: {
    background: '#f5f5f5',
    borderRadius: 4,
    padding: 12,
    fontSize: 13
  },
  blockquote: {
    borderColor: '#ddd',
    borderWidth: 4,
    background: '#f9f9f9',
    padding: 12
  },
  link: {
    color: '#6366f1',
    underline: true
  },
  hr: {
    color: '#e0e0e0',
    height: 1,
    marginY: 16
  }
}

const defaultTheme: ThemeConfig = {
  primaryColor: '#6366f1',
  fontFamily: DEFAULT_FONT_STACK,
  templateId: 'modern',
  pagePadding: 24,
  blockPadding: 16,
  blockGap: 12,
  blockDividerEnabled: true,
  blockDividerWidth: 1,
  blockDividerColor: 'rgba(0,0,0,0.06)',
  canvasZoom: 1.0,
  educationLayout: 'vertical', // 默认竖向排列
  markdownConfig: defaultMarkdownConfig
}

const defaultContent: ResumeContent = {
  profile: { name: '', title: '', email: '', phone: '', summary: '', location: '', avatar: '', summaryRenderMode: 'normal' },
  educations: [],
  experiences: [],
  projects: [],
  awards: [],
  skills: [],
  layout: { order: ['profile', 'educations', 'experiences', 'projects', 'skills', 'awards'] }
}

export const useResumeStore = defineStore('resume', {
  state: () => ({
    resumeId: null as string | null,
    content: JSON.parse(JSON.stringify(defaultContent)) as ResumeContent,
    themeConfig: { ...defaultTheme } as ThemeConfig,
    activeModuleId: null as string | null, // 当前选中的模块ID (例如 'profile', 'edu-1')
    activeModuleType: null as string | null, // 当前选中的模块的类型 (例如 'profile', 'education')
    // 撤销/重做 (2026-11-17 编写打磨②): 字符串快照栈, past/future 各上限 50 步;
    // historyBaseline = 最近一次已提交快照 (入栈与恢复的锚点), 空串表示尚未载入
    historyPast: [] as string[],
    historyFuture: [] as string[],
    historyBaseline: ''
  }),

  actions: {
    // 设置当前简历ID
    setResumeId(id: string | null) {
      this.resumeId = id
    },
    reset() {
      this.content = JSON.parse(JSON.stringify(defaultContent)) as ResumeContent
      this.themeConfig = { ...defaultTheme } as ThemeConfig
      this.activeModuleId = null
      this.activeModuleType = null
      this.resumeId = null
    },

    // ---- 撤销/重做 (2026-11-17 编写打磨②) ----
    /** 当前状态快照: 只含 content+themeConfig (不含 resumeId/title/选中态)；
     *  排除 canvasZoom——缩放是视图态, 不应成为历史步、恢复时不跳变 */
    historySnapshot() {
      const theme = { ...this.themeConfig } as Partial<ThemeConfig>
      delete theme.canvasZoom
      return JSON.stringify({ content: this.content, themeConfig: theme })
    },
    /** 载入完成后调用: 清空栈并以当前状态为历史起点 */
    resetHistory() {
      this.historyPast = []
      this.historyFuture = []
      this.historyBaseline = this.historySnapshot()
    },
    /** 提交一步历史 (编辑器变化稳定 600ms 后调用)。
     *  「当前===基线」判空让 undo/redo 恢复引发的 watch 自然空转, 无需 suppress 标志;
     *  基线为空串 = 尚未载入, 不提交 (防止空基线入栈导致恢复时 JSON.parse 抛错) */
    commitHistory() {
      if (!this.historyBaseline) return
      const cur = this.historySnapshot()
      if (cur === this.historyBaseline) return
      this.historyPast.push(this.historyBaseline)
      if (this.historyPast.length > 50) this.historyPast.shift()
      this.historyBaseline = cur
      this.historyFuture = []
    },
    undo() {
      this.commitHistory() // 先提交挂起的连续输入, 再回退
      if (!this.historyPast.length) return
      const snap = this.historyPast.pop() as string
      this.historyFuture.push(this.historyBaseline)
      this.historyBaseline = snap
      const zoom = this.themeConfig.canvasZoom // 缩放是视图态, 恢复内容时保留当前值
      this.fromJSON(JSON.parse(snap))
      this.themeConfig.canvasZoom = zoom
    },
    redo() {
      this.commitHistory()
      if (!this.historyFuture.length) return
      const snap = this.historyFuture.pop() as string
      this.historyPast.push(this.historyBaseline)
      this.historyBaseline = snap
      const zoom = this.themeConfig.canvasZoom
      this.fromJSON(JSON.parse(snap))
      this.themeConfig.canvasZoom = zoom
    },

    // 选中模块
    setActiveModule(id: string | null, type: string | null = null) {
      this.activeModuleId = id
      this.activeModuleType = type
    },

    // 更新整个模块数据 (例如 Profile)
    updateModuleData<K extends keyof ResumeContent>(moduleKey: K, data: Partial<ResumeContent[K]>) {
      if (typeof this.content[moduleKey] === 'object' && !Array.isArray(this.content[moduleKey])) {
        // 对象类型 (Profile)
        Object.assign(this.content[moduleKey], data)
      } else {
        // 数组类型，通常不应该直接调这个，而是调 updateItem
        this.content[moduleKey] = data as any
      }
    },

    // 更新列表型模块中的单项 (例如 Education)
    updateListItem(moduleKey: 'educations' | 'experiences' | 'projects' | 'awards' | 'skills', itemId: string, data: any) {
      const list = this.content[moduleKey] as any[]
      const index = list.findIndex(item => item.id === itemId)
      if (index !== -1) {
        list[index] = { ...list[index], ...data }
      }
    },

    // 添加列表项
    addListItem(moduleKey: 'educations' | 'experiences' | 'projects' | 'awards' | 'skills', item: any = {}) {
      const newItem = { id: uuid(8), renderMode: 'normal', ...item }
      ;(this.content[moduleKey] as any[]).push(newItem)
      return newItem.id
    },

    // 删除列表项
    removeListItem(moduleKey: 'educations' | 'experiences' | 'projects' | 'awards' | 'skills', itemId: string) {
      this.content[moduleKey] = (this.content[moduleKey] as any[]).filter(item => item.id !== itemId)
      if (this.activeModuleId === itemId) {
        this.activeModuleId = null
      }
    },

    // 移动列表项
    moveListItem(moduleKey: 'educations' | 'experiences' | 'projects' | 'awards' | 'skills', itemId: string, direction: 'up' | 'down') {
      const list = this.content[moduleKey] as any[]
      const index = list.findIndex(item => item.id === itemId)
      if (index === -1) {
        return
      }
      const target = direction === 'up' ? index - 1 : index + 1
      if (target < 0 || target >= list.length) {
        return
      }
      const tmp = list[index]
      list[index] = list[target]
      list[target] = tmp
    },

    // 更新布局顺序
    updateLayoutOrder(newOrder: string[]) {
      this.content.layout.order = newOrder
    },
    
    // 移动模块在布局中的位置
    moveModule(moduleKey: string, direction: 'up' | 'down') {
      const order = this.content.layout.order.slice()
      const idx = order.indexOf(moduleKey)
      if (idx === -1) {
        return
      }
      const target = direction === 'up' ? idx - 1 : idx + 1
      if (target < 0 || target >= order.length) {
        return
      }
      const tmp = order[idx]
      order[idx] = order[target]
      order[target] = tmp
      this.updateLayoutOrder(order)
    },

    // 更新主题配置
    updateTheme(config: Partial<ThemeConfig>) {
      Object.assign(this.themeConfig, config)
    },

    // 更新 Markdown 配置
    updateMarkdownConfig(path: string, value: any) {
      const keys = path.split('.');
      let target: any = this.themeConfig.markdownConfig;

      // 遍历路径设置值
      for (let i = 0; i < keys.length - 1; i++) {
        if (!target[keys[i]]) {
          target[keys[i]] = {};
        }
        target = target[keys[i]];
      }

      target[keys[keys.length - 1]] = value;
    },

    // ---- 技能模块统一读写入口 (2026-11-12): skills 恒为 SkillItem[], 禁止字符串数组直写 ----
    /** 右栏模块级行文本视图: SkillItem[] -> 逐行 name */
    getSkillsText() {
      return (this.content.skills || []).map((s) => s?.name || '').join('\n')
    },

    /** 行文本回写: 按 name 对齐保留既有 SkillItem (id/renderMode), 新增行补 id, 删除行自然移除 */
    setSkillsFromText(text: string) {
      const names = String(text || '')
        .split('\n')
        .map((n) => n.trim())
        .filter(Boolean)
      const prev = (this.content.skills || []) as Array<{ id?: string; name?: string; renderMode?: string }>
      this.content.skills = names.map((name) => {
        const hit = prev.find((s) => s && s.name === name)
        return hit
          ? (hit as any)
          : { id: uuid(8), name, renderMode: 'normal' as const }
      })
    },

    // 序列化
    toJSON() {
      return JSON.stringify({
        content: this.content,
        themeConfig: this.themeConfig
      })
    },

    toObject() {
      return {
        content: this.content,
        themeConfig: this.themeConfig
      }
    },

    // 反序列化
    fromJSON(textOrObj: any) {
      try {
        const obj = typeof textOrObj === 'string' ? JSON.parse(textOrObj || '{}') : (textOrObj || {})
        
        // 兼容旧数据结构 (如果有的话)，或者直接覆盖
        if (obj.content) {
          this.content = { ...defaultContent, ...obj.content }
        } else if (obj.blocks) {
          // TODO: 这里可能需要一个迁移逻辑，把旧的 blocks 转换为新的 content
        }
        
        if (obj.themeConfig) {
          this.themeConfig = { ...defaultTheme, ...obj.themeConfig }
          // canvasZoom 是编辑器视图状态，不随文档持久化：历史数据里的残留值不生效，恒以默认 100% 打开
          this.themeConfig.canvasZoom = defaultTheme.canvasZoom
        }
      } catch (e) {
        // 解析失败时保持默认状态
      }
    }
  }
})

export default useResumeStore

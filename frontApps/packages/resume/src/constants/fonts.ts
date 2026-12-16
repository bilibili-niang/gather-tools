/**
 * 简历字体预设（2026-11-17 简历样式与导出补全需求 §5.1）
 *
 * 单一来源：store 默认值、style 面板 Select 选项、存量回填脚本（.temp/resume-font-backfill）
 * 三处共用，改栈只改这里。
 *
 * 取值为完整 CSS font-family 栈（含通用族回退）——只存裸字体名（如历史值 'Inter'）
 * 在未安装该字体的环境会整串失效、退化为浏览器默认衬线，故契约即「栈」。
 * 仅用系统字体栈：webfont 受公司网络约束，且导出（html-to-image 截图）要求所见即所得。
 */

export interface FontPreset {
  label: string
  /** 完整 font-family 栈（直接写入 themeConfig.fontFamily） */
  value: string
}

/** 默认字体栈：与 packages/styles/src/base.scss 的 body 栈一致（默认 = 现状） */
export const DEFAULT_FONT_STACK =
  'Inter, -apple-system, "San Francisco", "Noto Sans SC", "Microsoft YaHei", sans-serif'

export const FONT_PRESETS: FontPreset[] = [
  { label: '系统默认', value: DEFAULT_FONT_STACK },
  { label: '宋体', value: '"SimSun", "Songti SC", serif' },
  { label: '楷体', value: '"KaiTi", "Kaiti SC", serif' },
  { label: '仿宋', value: '"FangSong", "STFangsong", serif' },
  { label: '衬线（Georgia）', value: 'Georgia, "Times New Roman", serif' }
]

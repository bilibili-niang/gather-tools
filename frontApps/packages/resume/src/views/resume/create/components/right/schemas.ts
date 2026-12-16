/**
 * Markdown 样式 SchemaForm 定义 (2026-11-17 打样)
 *
 * 右栏属性面板从手写 JSX 迁到 @pkg/jsf SchemaForm（与页面装修编辑器同款方案）：
 * - 全局配置 themeConfig.markdownConfig：schema 覆盖全部键（含此前无 UI 的 heading/hr），
 *   onChange 整树写回（jsf object field 原地改 key 后全量抛出，未覆盖键不会丢）
 * - 章节级覆盖 item.markdownStyle：仅边距 + 段落间距（原 MarkdownStyleConfig 5 字段口径）
 */

const px = (title: string, min: number, max: number) => ({
  title,
  type: 'number',
  widget: 'slider',
  config: { min, max, step: 1, suffix: 'px' }
})

const color = (title: string, defaultColor: string) => ({
  title,
  type: 'string',
  widget: 'color',
  default: defaultColor
})

/** 标题 h1~h4 共用结构 */
const headingProps = () => ({
  fontSize: px('字号', 8, 28),
  fontWeight: {
    title: '字重',
    type: 'number',
    widget: 'slider',
    config: { min: 100, max: 900, step: 100 }
  },
  color: color('颜色', '#333333'),
  marginTop: px('上间距', 0, 40),
  marginBottom: px('下间距', 0, 40)
})

/** 全局 Markdown 样式（themeConfig.markdownConfig） */
export const markdownGlobalSchema = {
  type: 'object',
  properties: {
    padding: {
      title: '内容边距',
      type: 'object',
      widget: 'group',
      properties: {
        top: px('上边距', 0, 48),
        right: px('右边距', 0, 48),
        bottom: px('下边距', 0, 48),
        left: px('左边距', 0, 48)
      }
    },
    paragraphGap: px('段落间距', 0, 24),
    list: {
      title: '列表',
      type: 'object',
      widget: 'group',
      properties: {
        indent: px('缩进', 0, 40),
        itemGap: px('项间距', 0, 16),
        bulletColor: color('圆点颜色', '#666666')
      }
    },
    heading: {
      title: '标题样式',
      type: 'object',
      widget: 'group',
      properties: {
        h1: { title: 'H1', type: 'object', widget: 'group', properties: headingProps() },
        h2: { title: 'H2', type: 'object', widget: 'group', properties: headingProps() },
        h3: { title: 'H3', type: 'object', widget: 'group', properties: headingProps() },
        h4: { title: 'H4', type: 'object', widget: 'group', properties: headingProps() }
      }
    },
    code: {
      title: '代码块',
      type: 'object',
      widget: 'group',
      properties: {
        background: color('背景色', '#f5f5f5'),
        borderRadius: px('圆角', 0, 16),
        padding: px('内边距', 0, 24),
        fontSize: px('字号', 8, 20)
      }
    },
    blockquote: {
      title: '引用块',
      type: 'object',
      widget: 'group',
      properties: {
        borderColor: color('左边框颜色', '#dddddd'),
        borderWidth: px('左边框宽度', 0, 8),
        background: color('背景色', '#f9f9f9'),
        padding: px('内边距', 0, 24)
      }
    },
    link: {
      title: '链接',
      type: 'object',
      widget: 'group',
      properties: {
        color: color('颜色', '#6366f1'),
        underline: { title: '显示下划线', type: 'boolean', widget: 'switch' }
      }
    },
    hr: {
      title: '分隔线',
      type: 'object',
      widget: 'group',
      properties: {
        color: color('颜色', '#e0e0e0'),
        height: px('高度', 0, 4),
        marginY: px('上下间距', 0, 32)
      }
    }
  }
}

/** 章节级 Markdown 样式（item.markdownStyle 覆盖），口径与原 MarkdownStyleConfig 一致（上限 20px） */
export const markdownChapterSchema = {
  type: 'object',
  properties: {
    padding: {
      title: '内容边距',
      type: 'object',
      widget: 'group',
      properties: {
        top: px('上边距', 0, 20),
        right: px('右边距', 0, 20),
        bottom: px('下边距', 0, 20),
        left: px('左边距', 0, 20)
      }
    },
    paragraphGap: px('段落间距', 0, 20)
  }
}

/**
 * 页面样式（themeConfig 平铺键）：只声明与 store 键 1:1 的属性，
 * 不造虚拟嵌套键（jsf object field 按 schema 键原地写值，虚拟键会污染 themeConfig）。
 * 字体 options 由调用方注入（FONT_OPTIONS 单源在 constants/fonts.ts）。
 * 按 templateId 裁剪 (2026-11-17)：模板里 display:none 的配置项属性面板同步隐藏——
 * 极简模板分隔线整组 display:none，故无「显示分隔线」开关。
 */
export const createPageStyleSchema = (fontOptions: { label: string; value: string }[], templateId: string) => {
  const properties: Record<string, any> = {
    primaryColor: { title: '主题色', type: 'string', widget: 'color' },
    fontFamily: {
      title: '字体',
      type: 'string',
      widget: 'select',
      config: { options: fontOptions }
    },
    pagePadding: px('页面内边距', 0, 96),
    blockPadding: px('模块内边距', 0, 96),
    blockGap: px('卡片间距', 0, 64)
  }
  if (templateId !== 'minimal') {
    properties.blockDividerEnabled = { title: '显示分隔线', type: 'boolean', widget: 'switch' }
  }
  return { type: 'object', properties }
}

/**
 * 分隔线明细：跟随 blockDividerEnabled 条件渲染（值仍写在 themeConfig 顶层平铺键）。
 * 模板裁剪：极简整组隐藏（返回 null 不渲染）；经典颜色被模板强制 #333（render-shared.scss
 * .resume-template-classic .block-divider #333 !important），只留粗细。
 */
export const createPageDividerSchema = (templateId: string) => {
  if (templateId === 'minimal') return null
  const properties: Record<string, any> = {
    blockDividerWidth: px('分隔线粗细', 0, 6)
  }
  if (templateId !== 'classic') {
    properties.blockDividerColor = { title: '分隔线颜色', type: 'string', widget: 'color', default: 'rgba(0,0,0,0.06)' }
  }
  return { type: 'object', properties }
}

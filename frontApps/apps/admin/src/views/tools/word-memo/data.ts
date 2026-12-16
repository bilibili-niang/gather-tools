// Word 备忘录数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const WORD_MEMO: MemoSection[] = [
  {
    id: 'shortcuts',
    title: '高频快捷键',
    items: [
      { term: 'Ctrl + Shift + N', desc: '清除格式为正文' },
      { term: 'Ctrl + Alt + 1/2/3', desc: '标题 1/2/3（配合导航窗格）' },
      { term: 'Ctrl + B / I / U', desc: '加粗 / 斜体 / 下划线' },
      { term: 'Ctrl + Shift + C / V', desc: '复制格式 / 粘贴格式（格式刷键盘版）' },
      { term: 'Ctrl + Enter', desc: '强制分页' },
      { term: 'Shift + F3', desc: '英文大小写循环切换' },
      { term: 'Ctrl + H', desc: '查找替换（支持通配符/正则式）' },
      { term: 'Ctrl + Z', desc: '撤销（Word 支持上百步）' },
      { term: 'Alt + 拖拽', desc: '矩形选择（竖向块选）' },
      { term: 'Ctrl + Shift + 8', desc: '显示编辑标记（¶）' }
    ]
  },
  {
    id: 'layout',
    title: '排版技巧',
    items: [
      { term: '样式 → 修改', desc: '改标题样式一次，全文联动（别手动加粗当标题）' },
      { term: '引用 → 目录', desc: '自动目录的前提是标题用样式' },
      { term: '布局 → 分隔符 → 下一页分节符', desc: '分节后才能每节独立页码/页眉' },
      { term: '段落 → 换行和分页 → 与下段同页', desc: '标题不孤行' },
      { term: '中文版式 → 允许标点溢出边界', desc: '标点悬挂，边缘更整齐' },
      { term: '选择性粘贴 → 无格式文本', desc: '粘贴网文去样式（Ctrl+Shift+V 部分版本可用）' },
      { term: '导航窗格（视图开启）', desc: '按标题跳转 + 拖拽调整章节顺序' }
    ]
  },
  {
    id: 'autocorrect',
    title: '自动更正与效率',
    items: [
      { term: '文件 → 选项 → 校对 → 自动更正', desc: '设缩写展开（如 zj→ 张嘉凯）' },
      { term: '输入三行 --- 再回车', desc: '快速分隔线（=== 双线、### 粗线）' },
      { term: 'Ctrl+F3 剪切入 Spike', desc: '多处收集后 Ctrl+Shift+F3 一次性粘贴' },
      { term: 'Shift+F5', desc: '跳回上次编辑位置（连续按循环）' },
      { term: '表格 → 布局 → 公式', desc: '表格内 =SUM(LEFT) 求和' }
    ]
  }
]

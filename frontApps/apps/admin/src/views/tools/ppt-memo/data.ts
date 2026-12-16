// PPT 备忘录数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const PPT_MEMO: MemoSection[] = [
  {
    id: 'shortcuts',
    title: '高频快捷键',
    items: [
      { term: 'F5 / Shift + F5', desc: '从头放映 / 从当前页放映' },
      { term: 'Ctrl + M', desc: '新建幻灯片' },
      { term: 'Ctrl + D', desc: '复制选中对象（等距再制）' },
      { term: 'Ctrl + G / Shift+Ctrl+G', desc: '组合 / 取消组合' },
      { term: 'Ctrl + 滚轮', desc: '画布缩放' },
      { term: 'Shift + 拖拽', desc: '等比缩放 / 水平垂直移动' },
      { term: 'Alt + 拖拽', desc: '复制拖出一份' },
      { term: 'Ctrl + Shift + C / V', desc: '复制 / 粘贴对象格式（动画属性也带）' },
      { term: '放映中按 数字+回车', desc: '跳到第 N 页' },
      { term: '放映中按 B / W', desc: '黑屏 / 白屏（聚焦讨论）' },
      { term: 'Ctrl + Z 到位后 Ctrl + Y', desc: '撤销 / 重做' }
    ]
  },
  {
    id: 'design',
    title: '设计速成',
    items: [
      { term: '设计 → 幻灯片大小', desc: '先定 16:9 / 4:3，别做完再改' },
      { term: '母版视图', desc: '改一次全局生效（logo、页码、字体）' },
      { term: '对齐工具（格式 → 对齐）', desc: '先全选再对齐，拒绝手拖' },
      { term: '取色器', desc: '形状填充 → 取色器吸品牌色' },
      { term: '删背景（图片格式）', desc: '一键抠主体（简单背景有效）' },
      { term: '平滑切换（Morph）', desc: '同对象跨页连续动画，高级感低成本' }
    ]
  },
  {
    id: 'present',
    title: '放映与导出',
    items: [
      { term: '演讲者视图', desc: '双屏：观众看幻灯片，你看备注+计时' },
      { term: '文件 → 导出 → PDF', desc: '字体不跑版的交付格式' },
      { term: '文件 → 选项 → 保存 → 嵌入字体', desc: '换机放映不缺字' },
      { term: '排练计时', desc: '幻灯片放映 → 排练计时，练节奏' },
      { term: 'Ctrl+P 打印讲义', desc: '一页多张+备注线，当讲义发' }
    ]
  }
]

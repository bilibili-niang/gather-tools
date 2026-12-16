// Excel 备忘录数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const EXCEL_MEMO: MemoSection[] = [
  {
    id: 'formulas',
    title: '高频函数',
    items: [
      { term: '=VLOOKUP(A2, D:E, 2, 0)', desc: '按首列精确查找取值（0=精确匹配）' },
      { term: '=XLOOKUP(A2, D:D, E:E, "未找到")', desc: '现代查找（无方向限制，带默认值）' },
      { term: '=SUMIFS(C:C, A:A, "华东", B:B, ">100")', desc: '多条件求和' },
      { term: '=COUNTIFS(A:A, "<>")+COUNTA(A2:A99)', desc: '条件计数；COUNTA 数非空' },
      { term: '=IFERROR(A2/B2, "-")', desc: '错误兜底显示' },
      { term: '=TEXT(A2, "yyyy-mm-dd")', desc: '格式化数字/日期为文本' },
      { term: '=TEXTJOIN("-", 1, A2:C2)', desc: '拼接（忽略空值）' },
      { term: '=SUBSTITUTE(A2, "旧", "新")', desc: '文本替换；配合 TRIM 去空白' },
      { term: '=UNIQUE(FILTER(A:A, B:B="x"))', desc: '过滤+去重（动态数组）' },
      { term: '=LEFT/RIGHT/MID(A2, n)', desc: '截取文本' },
      { term: '=DATEDIF(A2, B2, "d")', desc: '日期间隔（隐藏函数）' },
      { term: '=AVERAGEIFS / MAXIFS', desc: '多条件均值 / 最大值' }
    ]
  },
  {
    id: 'shortcuts',
    title: '快捷键',
    items: [
      { term: 'Ctrl + 方向键', desc: '跳到数据区边缘；加 Shift 选中' },
      { term: 'Ctrl + Shift + L', desc: '开启/关闭筛选' },
      { term: 'Alt + =', desc: '快速 AutoSum' },
      { term: 'Ctrl + ;', desc: '插入当前日期' },
      { term: 'F4', desc: '绝对/相对引用切换（$A$1）；重复上一操作' },
      { term: 'Ctrl + T', desc: '转为超级表（结构化引用）' },
      { term: 'Alt + Enter', desc: '单元格内换行' },
      { term: 'Ctrl + E', desc: '智能填充（Flash Fill）' },
      { term: 'Ctrl + Shift + $ / %', desc: '货币格式 / 百分比格式' },
      { term: 'Ctrl + PgUp/PgDn', desc: '切换工作表' }
    ]
  },
  {
    id: 'tips',
    title: '实用技巧',
    items: [
      { term: '数据 → 分列', desc: '按分隔符拆列，还能纠正「数字型文本」' },
      { term: '条件格式 → 重复值', desc: '高亮重复项' },
      { term: '删除重复项（数据页签）', desc: '按列去重' },
      { term: '冻结窗格', desc: '视图 → 冻结首行/首列' },
      { term: '名称框输入 A1:Z99999', desc: '快速选区/定位' },
      { term: '=N(注释)', desc: '公式内加注释不报错的小技巧' }
    ]
  }
]

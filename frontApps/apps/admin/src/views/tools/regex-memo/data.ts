// 正则速查表数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const REGEX_MEMO: MemoSection[] = [
  {
    id: 'chars',
    title: '字符类',
    items: [
      { term: '\\d \\D', desc: '数字 / 非数字（[0-9]）' },
      { term: '\\w \\W', desc: '单词字符 / 非单词字符（[A-Za-z0-9_]）' },
      { term: '\\s \\S', desc: '空白 / 非空白（含空格、制表、换行）' },
      { term: '.', desc: '任意字符（不含换行；s 标志下含）' },
      { term: '[abc] / [^abc]', desc: '字符集合 / 取反' },
      { term: '[a-z] / [\\u4e00-\\u9fa5]', desc: '范围；中文范围' },
      { term: '\\b', desc: '单词边界（\\bword\\b 精确匹配单词）' },
      { term: '\\p{L}', desc: 'Unicode 属性（需 u 标志），L=字母 N=数字 Han=中文' }
    ]
  },
  {
    id: 'quantifiers',
    title: '量词',
    items: [
      { term: '* / +', desc: '0+ 次 / 1+ 次（贪婪）' },
      { term: '?', desc: '0 或 1 次' },
      { term: '{n} {n,} {n,m}', desc: '精确 n 次 / 至少 n 次 / n~m 次' },
      { term: '*? +? ??', desc: '惰性匹配（尽量少）' },
      { term: '(?=x) (?!x)', desc: '正向 / 负向先行断言' },
      { term: '(?<=x) (?<!x)', desc: '正向 / 负向后行断言' }
    ]
  },
  {
    id: 'groups',
    title: '分组与引用',
    items: [
      { term: '(abc)', desc: '捕获组，$1 / \\1 引用' },
      { term: '(?:abc)', desc: '非捕获组（不占编号）' },
      { term: '(?<name>abc)', desc: '命名组，$<name> 引用' },
      { term: '$& $` $\'', desc: '整体匹配 / 其前 / 其后（replace 中用）' }
    ]
  },
  {
    id: 'flags',
    title: '标志位',
    items: [
      { term: 'g', desc: '全局（exec/replace 全部匹配）' },
      { term: 'i', desc: '忽略大小写' },
      { term: 'm', desc: '多行：^ $ 匹配行首行尾' },
      { term: 's', desc: '单行：. 匹配换行' },
      { term: 'u', desc: 'Unicode 模式（码点/属性类）' },
      { term: 'v', desc: '更严格 Unicode 集（u 加强版）' },
      { term: 'y', desc: '粘性：从 lastIndex 起匹配' }
    ]
  },
  {
    id: 'recipes',
    title: '常用配方',
    items: [
      { term: '^[\\w.-]+@[\\w-]+(\\.[\\w-]+)+$', desc: '邮箱（宽松）' },
      { term: '^1[3-9]\\d{9}$', desc: '中国手机号' },
      { term: '^\\d{17}[\\dXx]$', desc: '身份证 18 位' },
      { term: '^(https?:)?\\/\\/[^\\s]+$', desc: 'URL（宽松）' },
      { term: '^\\d{4}-\\d{2}-\\d{2}$', desc: '日期 YYYY-MM-DD' },
      { term: '(.)\\1+', desc: '连续重复字符（回溯引用）' },
      { term: '[\\u4e00-\\u9fa5]+', desc: '提取中文' }
    ]
  }
]

// ============================================================
// 攒点工具箱 · 工具注册表（唯一数据源）
//
// 消费方：views/tools/index.tsx（门户卡片墙/搜索）、
// components/landing/ToolMegaMenu（header hover 大卡片）、
// 各工具页 routeMeta。新增工具 = 建目录 views/tools/<key>/ + 本表加一行，
// 卡片、门户、搜索三处自动出现（需求文档 FR-A10/G1）。
//
// 依赖分级（dependencyLevel）：
//   A 纯前端零依赖 ｜ B 纯前端+轻量库/字典 ｜ C 需外部数据源/后端
//   ｜ D 需浏览器权限 ｜ E 内容指引页
// 波次（wave）：交付批次；wave <= RELEASED_WAVE 即视为已上线，
// 未上线工具在门户/卡片渲染「规划中」占位（FR-A8）。
// ============================================================

export type ToolCategory =
  | '备忘录'
  | '计算器'
  | '转换器'
  | '文本'
  | '图片和视频'
  | '测量计时'
  | '加密安全'
  | '网络'
  | '网页工具'
  | '开发工具'
  | '信息查询'

export type ToolDependency = 'A' | 'B' | 'C' | 'D' | 'E'

export interface ToolMeta {
  /** 路由段 = views/tools/<key> 目录名 */
  key: string
  title: string
  /** i18n 键：tools.item.<key>.title / .desc（中文 title/description 保留作搜索与兜底） */
  labelKey: string
  descKey: string
  description: string
  /** antd 图标名（与 routeMeta.icon 同源） */
  icon: string
  category: ToolCategory
  dependencyLevel: ToolDependency
  /** 交付波次 1~5 */
  wave: 1 | 2 | 3 | 4 | 5
  /** 门户/卡片搜索关键词 */
  keywords: string[]
}

/** 门户页分类展示顺序（同参考站侧栏） */
export const TOOL_CATEGORIES: Array<{ key: string; label: ToolCategory }> = [
  { key: 'memo', label: '备忘录' },
  { key: 'calculator', label: '计算器' },
  { key: 'converter', label: '转换器' },
  { key: 'text', label: '文本' },
  { key: 'image_video', label: '图片和视频' },
  { key: 'measure_time', label: '测量计时' },
  { key: 'crypto_security', label: '加密安全' },
  { key: 'network', label: '网络' },
  { key: 'web', label: '网页工具' },
  { key: 'dev', label: '开发工具' },
  { key: 'info', label: '信息查询' },
]

/** 当前已发布波次：每交付一波 +1（当前 W5 · 109 工具全量上线） */
export const RELEASED_WAVE = 5

export const isToolAvailable = (tool: ToolMeta) => tool.wave <= RELEASED_WAVE

export const TOOL_REGISTRY: ToolMeta[] = [
  // —— 备忘录（E 类内容页）——
  { key: 'excel-memo', title: 'Excel 备忘录', labelKey: 'tools.item.excel-memo.title', descKey: 'tools.item.excel-memo.desc', description: 'Excel 函数、快捷键与操作速查', icon: 'TableOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['excel', '函数', '快捷键'] },
  { key: 'word-memo', title: 'Word 备忘录', labelKey: 'tools.item.word-memo.title', descKey: 'tools.item.word-memo.desc', description: 'Word 排版、快捷键与技巧速查', icon: 'FileWordOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['word', '排版'] },
  { key: 'ppt-memo', title: 'PPT 备忘录', labelKey: 'tools.item.ppt-memo.title', descKey: 'tools.item.ppt-memo.desc', description: 'PPT 快捷键、设计与放映技巧速查', icon: 'FilePptOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['ppt', '演示'] },
  { key: 'windows-memo', title: 'Windows 备忘录', labelKey: 'tools.item.windows-memo.title', descKey: 'tools.item.windows-memo.desc', description: 'Windows 命令、设置入口与快捷键速查', icon: 'DesktopOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['windows', '快捷键'] },
  { key: 'linux-memo', title: 'Linux 备忘录', labelKey: 'tools.item.linux-memo.title', descKey: 'tools.item.linux-memo.desc', description: 'Linux 命令、权限与包管理速查', icon: 'CodeOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['linux', '命令'] },
  { key: 'git-memo', title: 'Git 备忘录', labelKey: 'tools.item.git-memo.title', descKey: 'tools.item.git-memo.desc', description: 'Git 常用命令速查', icon: 'BranchesOutlined', category: '备忘录', dependencyLevel: 'E', wave: 3, keywords: ['git', '命令'] },

  // —— 计算器 ——
  { key: 'time-calculator', title: '时间计算器', labelKey: 'tools.item.time-calculator.title', descKey: 'tools.item.time-calculator.desc', description: '算时间间隔、工作日与节假日，时间加减', icon: 'ClockCircleOutlined', category: '计算器', dependencyLevel: 'A', wave: 1, keywords: ['时间', '日期', '工作日', '节假日', '倒计时'] },
  { key: 'mortgage-calculator', title: '房贷计算器', labelKey: 'tools.item.mortgage-calculator.title', descKey: 'tools.item.mortgage-calculator.desc', description: '等额本息/本金月供利息，组合贷款与 LPR', icon: 'BankOutlined', category: '计算器', dependencyLevel: 'A', wave: 2, keywords: ['房贷', '月供', '利息', 'lpr'] },
  { key: 'life-calculator', title: '人生计算器', labelKey: 'tools.item.life-calculator.title', descKey: 'tools.item.life-calculator.desc', description: '已活天数、人生进度与关键节点', icon: 'HeartOutlined', category: '计算器', dependencyLevel: 'A', wave: 2, keywords: ['人生', '进度', '退休'] },
  { key: 'math-evaluator', title: '数学计算器', labelKey: 'tools.item.math-evaluator.title', descKey: 'tools.item.math-evaluator.desc', description: '数学表达式实时求值（三角/对数/幂）', icon: 'FunctionOutlined', category: '计算器', dependencyLevel: 'B', wave: 2, keywords: ['数学', '表达式', '计算'] },
  { key: 'eta-calculator', title: '预计到达时间计算器', labelKey: 'tools.item.eta-calculator.title', descKey: 'tools.item.eta-calculator.desc', description: '按完成速度估算全部任务总耗时', icon: 'SendOutlined', category: '计算器', dependencyLevel: 'A', wave: 2, keywords: ['eta', '耗时', '估算'] },
  { key: 'percentage-calculator', title: '百分比计算器', labelKey: 'tools.item.percentage-calculator.title', descKey: 'tools.item.percentage-calculator.desc', description: '数值与百分比双向换算', icon: 'PercentageOutlined', category: '计算器', dependencyLevel: 'A', wave: 2, keywords: ['百分比', '换算'] },

  // —— 转换器 ——
  { key: 'date-converter', title: '日期时间转换器', labelKey: 'tools.item.date-converter.title', descKey: 'tools.item.date-converter.desc', description: '日期字符串/时间戳/MongoDB ObjectId 互转', icon: 'FieldTimeOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['时间戳', '日期', '转换'] },
  { key: 'length-converter', title: '长度转换器', labelKey: 'tools.item.length-converter.title', descKey: 'tools.item.length-converter.desc', description: '长度单位双栏互换', icon: 'ColumnWidthOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['长度', '单位', '米'] },
  { key: 'mass-converter', title: '质量转换器', labelKey: 'tools.item.mass-converter.title', descKey: 'tools.item.mass-converter.desc', description: '质量单位双栏互换', icon: 'ScalingSquaresOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['质量', '重量', '千克'] },
  { key: 'area-converter', title: '面积转换器', labelKey: 'tools.item.area-converter.title', descKey: 'tools.item.area-converter.desc', description: '面积单位双栏互换', icon: 'BorderOuterOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['面积', '平方米', '亩'] },
  { key: 'energy-converter', title: '能量转换器', labelKey: 'tools.item.energy-converter.title', descKey: 'tools.item.energy-converter.desc', description: '能量单位双栏互换', icon: 'ThunderboltOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['能量', '焦耳', '卡路里'] },
  { key: 'currency-converter', title: '汇率转换器', labelKey: 'tools.item.currency-converter.title', descKey: 'tools.item.currency-converter.desc', description: '实时汇率换算（需联网获取牌价）', icon: 'DollarOutlined', category: '转换器', dependencyLevel: 'C', wave: 5, keywords: ['汇率', '货币', '美元'] },
  { key: 'base-converter', title: '进制转换器', labelKey: 'tools.item.base-converter.title', descKey: 'tools.item.base-converter.desc', description: '2~36 进制任意互转', icon: 'ApartmentOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['进制', '二进制', '十六进制'] },
  { key: 'roman-numeral-converter', title: '罗马数字转换器', labelKey: 'tools.item.roman-numeral-converter.title', descKey: 'tools.item.roman-numeral-converter.desc', description: '数字与罗马数字双向转换', icon: 'ItalicOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['罗马', '数字'] },
  { key: 'base64-string-converter', title: 'Base64 编码/解码', labelKey: 'tools.item.base64-string-converter.title', descKey: 'tools.item.base64-string-converter.desc', description: '字符串与 Base64 双向转换', icon: 'SwapOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['base64', '编码', '解码'] },
  { key: 'base64-file-converter', title: 'Base64 文件编码', labelKey: 'tools.item.base64-file-converter.title', descKey: 'tools.item.base64-file-converter.desc', description: '文件与 Base64 双向转换', icon: 'FileZipOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['base64', '文件'] },
  { key: 'color-converter', title: '颜色选择器', labelKey: 'tools.item.color-converter.title', descKey: 'tools.item.color-converter.desc', description: 'HEX/RGB 等颜色格式互转', icon: 'BgColorsOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['颜色', 'hex', 'rgb'] },
  { key: 'case-converter', title: '大小写转换器', labelKey: 'tools.item.case-converter.title', descKey: 'tools.item.case-converter.desc', description: '大小写、驼峰等多种格式转换', icon: 'FontSizeOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['大小写', '驼峰'] },
  { key: 'amount-to-words', title: '金额大写转换', labelKey: 'tools.item.amount-to-words.title', descKey: 'tools.item.amount-to-words.desc', description: '人民币金额转中文大写', icon: 'PayCircleOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['金额', '大写', '人民币'] },
  { key: 'text-to-nato-alphabet', title: '字母代号转换', labelKey: 'tools.item.text-to-nato-alphabet.title', descKey: 'tools.item.text-to-nato-alphabet.desc', description: '文本转 NATO 音标字母', icon: 'AudioOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['nato', '音标', '代号'] },
  { key: 'text-to-binary', title: '文本转二进制', labelKey: 'tools.item.text-to-binary.title', descKey: 'tools.item.text-to-binary.desc', description: '文本与二进制双向转换', icon: 'CodeSandboxOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['二进制', '文本'] },
  { key: 'text-to-unicode', title: '文本转 Unicode 编码', labelKey: 'tools.item.text-to-unicode.title', descKey: 'tools.item.text-to-unicode.desc', description: '文本与 Unicode 转义双向转换', icon: 'TranslationOutlined', category: '转换器', dependencyLevel: 'A', wave: 3, keywords: ['unicode', '编码'] },
  { key: 'yaml-to-json-converter', title: 'YAML 转 JSON', labelKey: 'tools.item.yaml-to-json-converter.title', descKey: 'tools.item.yaml-to-json-converter.desc', description: 'YAML 粘贴转 JSON', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['yaml', 'json'] },
  { key: 'json-to-yaml-converter', title: 'JSON 转 YAML', labelKey: 'tools.item.json-to-yaml-converter.title', descKey: 'tools.item.json-to-yaml-converter.desc', description: 'JSON 粘贴转 YAML', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['json', 'yaml'] },
  { key: 'yaml-to-toml', title: 'YAML 到 TOML', labelKey: 'tools.item.yaml-to-toml.title', descKey: 'tools.item.yaml-to-toml.desc', description: 'YAML 粘贴转 TOML', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['yaml', 'toml'] },
  { key: 'json-to-toml', title: 'JSON 转 TOML', labelKey: 'tools.item.json-to-toml.title', descKey: 'tools.item.json-to-toml.desc', description: 'JSON 粘贴转 TOML', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['json', 'toml'] },
  { key: 'toml-to-json', title: 'TOML 转 JSON', labelKey: 'tools.item.toml-to-json.title', descKey: 'tools.item.toml-to-json.desc', description: 'TOML 粘贴转 JSON', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['toml', 'json'] },
  { key: 'toml-to-yaml', title: 'TOML 转 YAML', labelKey: 'tools.item.toml-to-yaml.title', descKey: 'tools.item.toml-to-yaml.desc', description: 'TOML 粘贴转 YAML', icon: 'FileDoneOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['toml', 'yaml'] },
  { key: 'xml-to-json', title: 'XML 转 JSON', labelKey: 'tools.item.xml-to-json.title', descKey: 'tools.item.xml-to-json.desc', description: 'XML 粘贴转 JSON', icon: 'FileTextOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['xml', 'json'] },
  { key: 'json-to-xml', title: 'JSON 转 XML', labelKey: 'tools.item.json-to-xml.title', descKey: 'tools.item.json-to-xml.desc', description: 'JSON 粘贴转 XML', icon: 'FileTextOutlined', category: '转换器', dependencyLevel: 'B', wave: 2, keywords: ['json', 'xml'] },
  { key: 'list-converter', title: '列表格式转换', labelKey: 'tools.item.list-converter.title', descKey: 'tools.item.list-converter.desc', description: '列表行去重/排序/包裹/分隔符处理', icon: 'UnorderedListOutlined', category: '转换器', dependencyLevel: 'A', wave: 2, keywords: ['列表', '去重', '排序'] },
  { key: 'markdown-to-html', title: 'Markdown 转 HTML', labelKey: 'tools.item.markdown-to-html.title', descKey: 'tools.item.markdown-to-html.desc', description: 'Markdown 渲染为 HTML，可打印 PDF', icon: 'FileMarkdownOutlined', category: '转换器', dependencyLevel: 'B', wave: 3, keywords: ['markdown', 'html'] },

  // —— 文本 ——
  { key: 'lorem-ipsum-generator', title: '占位文字生成器', labelKey: 'tools.item.lorem-ipsum-generator.title', descKey: 'tools.item.lorem-ipsum-generator.desc', description: '生成 lorem ipsum 占位段落', icon: 'AlignLeftOutlined', category: '文本', dependencyLevel: 'A', wave: 3, keywords: ['占位', 'lorem'] },
  { key: 'text-statistics', title: '文本统计', labelKey: 'tools.item.text-statistics.title', descKey: 'tools.item.text-statistics.desc', description: '字数/字符统计，支持文本清洗', icon: 'CalculatorOutlined', category: '文本', dependencyLevel: 'A', wave: 3, keywords: ['字数', '统计'] },
  { key: 'emoji-picker', title: '表情符号选择器', labelKey: 'tools.item.emoji-picker.title', descKey: 'tools.item.emoji-picker.desc', description: 'Emoji 搜索复制，含码点与代理对', icon: 'SmileOutlined', category: '文本', dependencyLevel: 'B', wave: 3, keywords: ['emoji', '表情'] },
  { key: 'string-obfuscator', title: '文字混淆工具', labelKey: 'tools.item.string-obfuscator.title', descKey: 'tools.item.string-obfuscator.desc', description: '零宽字符混淆文本', icon: 'EyeInvisibleOutlined', category: '文本', dependencyLevel: 'A', wave: 3, keywords: ['混淆', '零宽'] },
  { key: 'text-diff', title: '文本比较', labelKey: 'tools.item.text-diff.title', descKey: 'tools.item.text-diff.desc', description: '双栏文本差异对比', icon: 'DiffOutlined', category: '文本', dependencyLevel: 'B', wave: 2, keywords: ['diff', '比较', '差异'] },
  { key: 'numeronym-generator', title: '单词缩写生成器', labelKey: 'tools.item.numeronym-generator.title', descKey: 'tools.item.numeronym-generator.desc', description: '单词转 i18n 式数字缩写', icon: 'CompressOutlined', category: '文本', dependencyLevel: 'A', wave: 3, keywords: ['缩写', 'i18n'] },
  { key: 'ascii-text-drawer', title: '字符画生成器', labelKey: 'tools.item.ascii-text-drawer.title', descKey: 'tools.item.ascii-text-drawer.desc', description: '文本转 ASCII 艺术字', icon: 'PictureOutlined', category: '文本', dependencyLevel: 'B', wave: 3, keywords: ['ascii', '字符画'] },
  { key: 'martian-text-generator', title: '火星文生成器', labelKey: 'tools.item.martian-text-generator.title', descKey: 'tools.item.martian-text-generator.desc', description: '文本转火星文', icon: 'FireOutlined', category: '文本', dependencyLevel: 'A', wave: 3, keywords: ['火星文'] },
  { key: 'simplified-traditional-converter', title: '简繁转换', labelKey: 'tools.item.simplified-traditional-converter.title', descKey: 'tools.item.simplified-traditional-converter.desc', description: '简体与繁体互转，支持港台用词', icon: 'LanguagesOutlined', category: '文本', dependencyLevel: 'B', wave: 3, keywords: ['简繁', '繁体', '简体'] },

  // —— 图片和视频 ——
  { key: 'image-compressor', title: '图片压缩', labelKey: 'tools.item.image-compressor.title', descKey: 'tools.item.image-compressor.desc', description: '本地图片压缩，数据不出浏览器', icon: 'FileImageOutlined', category: '图片和视频', dependencyLevel: 'A', wave: 4, keywords: ['图片', '压缩'] },
  { key: 'qrcode-generator', title: '二维码生成器', labelKey: 'tools.item.qrcode-generator.title', descKey: 'tools.item.qrcode-generator.desc', description: '文本/链接生成二维码并下载', icon: 'QrcodeOutlined', category: '图片和视频', dependencyLevel: 'B', wave: 4, keywords: ['二维码', 'qr'] },
  { key: 'qr-code-reader', title: '二维码解析', labelKey: 'tools.item.qr-code-reader.title', descKey: 'tools.item.qr-code-reader.desc', description: '图片解码二维码内容', icon: 'ScanOutlined', category: '图片和视频', dependencyLevel: 'B', wave: 4, keywords: ['二维码', '解析'] },
  { key: 'wifi-qrcode-generator', title: 'WiFi 二维码生成', labelKey: 'tools.item.wifi-qrcode-generator.title', descKey: 'tools.item.wifi-qrcode-generator.desc', description: 'WiFi 信息生成扫码连网二维码', icon: 'WifiOutlined', category: '图片和视频', dependencyLevel: 'A', wave: 4, keywords: ['wifi', '二维码'] },
  { key: 'svg-placeholder-generator', title: '图片占位符生成器', labelKey: 'tools.item.svg-placeholder-generator.title', descKey: 'tools.item.svg-placeholder-generator.desc', description: '自定义尺寸文字生成 SVG 占位图', icon: 'PicCenterOutlined', category: '图片和视频', dependencyLevel: 'A', wave: 4, keywords: ['占位图', 'svg'] },
  { key: 'camera-recorder', title: '摄像头录制', labelKey: 'tools.item.camera-recorder.title', descKey: 'tools.item.camera-recorder.desc', description: '摄像头拍照与录制（需授权）', icon: 'VideoCameraOutlined', category: '图片和视频', dependencyLevel: 'D', wave: 4, keywords: ['摄像头', '录制'] },

  // —— 测量计时 ——
  { key: 'chronometer', title: '计时器', labelKey: 'tools.item.chronometer.title', descKey: 'tools.item.chronometer.desc', description: '秒表计时与重置', icon: 'HourglassOutlined', category: '测量计时', dependencyLevel: 'A', wave: 4, keywords: ['秒表', '计时'] },
  { key: 'temperature-converter', title: '温度转换器', labelKey: 'tools.item.temperature-converter.title', descKey: 'tools.item.temperature-converter.desc', description: '摄氏/华氏/开尔文等多温标互转', icon: 'FireTwoTone', category: '测量计时', dependencyLevel: 'A', wave: 2, keywords: ['温度', '摄氏', '华氏'] },
  { key: 'benchmark-builder', title: '性能测试工具', labelKey: 'tools.item.benchmark-builder.title', descKey: 'tools.item.benchmark-builder.desc', description: '测试组测量值统计对比', icon: 'DashboardOutlined', category: '测量计时', dependencyLevel: 'A', wave: 4, keywords: ['基准', '性能'] },

  // —— 加密安全 ——
  { key: 'token-generator', title: '令牌生成器', labelKey: 'tools.item.token-generator.title', descKey: 'tools.item.token-generator.desc', description: '随机安全令牌生成', icon: 'KeyOutlined', category: '加密安全', dependencyLevel: 'A', wave: 2, keywords: ['令牌', '随机'] },
  { key: 'hash-text', title: '文本哈希计算', labelKey: 'tools.item.hash-text.title', descKey: 'tools.item.hash-text.desc', description: 'MD5/SHA 族六种摘要并行输出', icon: 'NumberOutlined', category: '加密安全', dependencyLevel: 'A', wave: 2, keywords: ['hash', 'md5', 'sha'] },
  { key: 'bcrypt', title: '加密', labelKey: 'tools.item.bcrypt.title', descKey: 'tools.item.bcrypt.desc', description: 'bcrypt 哈希与比对校验', icon: 'LockOutlined', category: '加密安全', dependencyLevel: 'B', wave: 5, keywords: ['bcrypt', '哈希'] },
  { key: 'uuid-generator', title: '唯一标识生成器', labelKey: 'tools.item.uuid-generator.title', descKey: 'tools.item.uuid-generator.desc', description: 'NIL/v1/v3/v4/v5 批量生成', icon: 'FingerprintOutlined', category: '加密安全', dependencyLevel: 'A', wave: 1, keywords: ['uuid', 'guid'] },
  { key: 'ulid-generator', title: '排序唯一标识生成器', labelKey: 'tools.item.ulid-generator.title', descKey: 'tools.item.ulid-generator.desc', description: '批量 ULID，原始/JSON 格式', icon: 'OrderedListOutlined', category: '加密安全', dependencyLevel: 'A', wave: 2, keywords: ['ulid', '排序'] },
  { key: 'encryption', title: '加密/解密文本', labelKey: 'tools.item.encryption.title', descKey: 'tools.item.encryption.desc', description: '对称密钥文本加解密', icon: 'SafetyOutlined', category: '加密安全', dependencyLevel: 'B', wave: 5, keywords: ['加密', '解密', 'aes'] },
  { key: 'bip39-generator', title: '助记词密码生成器', labelKey: 'tools.item.bip39-generator.title', descKey: 'tools.item.bip39-generator.desc', description: '熵生成 BIP39 助记词组', icon: 'BlocksOutlined', category: '加密安全', dependencyLevel: 'B', wave: 5, keywords: ['bip39', '助记词'] },
  { key: 'hmac-generator', title: 'HMAC 校验码生成器', labelKey: 'tools.item.hmac-generator.title', descKey: 'tools.item.hmac-generator.desc', description: '密钥消息 HMAC 签名', icon: 'CheckCircleOutlined', category: '加密安全', dependencyLevel: 'A', wave: 2, keywords: ['hmac', '签名'] },
  { key: 'rsa-key-pair-generator', title: 'RSA 加密密钥生成', labelKey: 'tools.item.rsa-key-pair-generator.title', descKey: 'tools.item.rsa-key-pair-generator.desc', description: 'RSA 公私钥对生成', icon: 'KeysOutlined', category: '加密安全', dependencyLevel: 'A', wave: 5, keywords: ['rsa', '密钥'] },
  { key: 'password-strength-analyser', title: '密码强度分析仪', labelKey: 'tools.item.password-strength-analyser.title', descKey: 'tools.item.password-strength-analyser.desc', description: '密码强度评估与强密码生成', icon: 'SafetyCertificateOutlined', category: '加密安全', dependencyLevel: 'B', wave: 5, keywords: ['密码', '强度'] },
  { key: 'pdf-signature-checker', title: 'PDF 电子签名检查', labelKey: 'tools.item.pdf-signature-checker.title', descKey: 'tools.item.pdf-signature-checker.desc', description: '校验 PDF 签名有效性', icon: 'FileProtectOutlined', category: '加密安全', dependencyLevel: 'B', wave: 5, keywords: ['pdf', '签名'] },
  { key: 'data-masker', title: '数据脱敏', labelKey: 'tools.item.data-masker.title', descKey: 'tools.item.data-masker.desc', description: '手机号/身份证/邮箱/银行卡批量打码', icon: 'StopOutlined', category: '加密安全', dependencyLevel: 'A', wave: 3, keywords: ['脱敏', '隐私', '打码'] },

  // —— 网络 ——
  { key: 'local-ip-address', title: '本地 IP 地址', labelKey: 'tools.item.local-ip-address.title', descKey: 'tools.item.local-ip-address.desc', description: '枚举本机 IPv4/IPv6 地址（需授权）', icon: 'GlobalOutlined', category: '网络', dependencyLevel: 'C', wave: 5, keywords: ['ip', '本机'] },
  { key: 'local-mac-address', title: '本地 MAC 地址', labelKey: 'tools.item.local-mac-address.title', descKey: 'tools.item.local-mac-address.desc', description: '各系统查看 MAC 地址的方法指引', icon: 'LaptopOutlined', category: '网络', dependencyLevel: 'E', wave: 3, keywords: ['mac', '物理地址'] },
  { key: 'ipv4-subnet-calculator', title: 'IP 子网计算器', labelKey: 'tools.item.ipv4-subnet-calculator.title', descKey: 'tools.item.ipv4-subnet-calculator.desc', description: 'IPv4/CIDR 子网划分全参数计算', icon: 'PartitionOutlined', category: '网络', dependencyLevel: 'A', wave: 2, keywords: ['子网', 'cidr', '掩码'] },
  { key: 'ipv4-address-converter', title: 'IP 地址格式转换', labelKey: 'tools.item.ipv4-address-converter.title', descKey: 'tools.item.ipv4-address-converter.desc', description: 'IPv4 转十进制/十六进制/IPv6', icon: 'SwapRightOutlined', category: '网络', dependencyLevel: 'A', wave: 2, keywords: ['ip', '转换'] },
  { key: 'ipv4-range-expander', title: 'IP 地址范围展开', labelKey: 'tools.item.ipv4-range-expander.title', descKey: 'tools.item.ipv4-range-expander.desc', description: '起止地址展开为 CIDR 范围', icon: 'NodeIndexOutlined', category: '网络', dependencyLevel: 'A', wave: 2, keywords: ['ip', '范围'] },
  { key: 'mac-address-lookup', title: 'MAC 地址查询', labelKey: 'tools.item.mac-address-lookup.title', descKey: 'tools.item.mac-address-lookup.desc', description: 'MAC 查 OUI 厂商与公司信息', icon: 'SearchOutlined', category: '网络', dependencyLevel: 'B', wave: 5, keywords: ['mac', '厂商'] },
  { key: 'mac-address-generator', title: 'MAC 地址生成', labelKey: 'tools.item.mac-address-generator.title', descKey: 'tools.item.mac-address-generator.desc', description: '批量随机 MAC，可设前缀分隔符', icon: 'ApiOutlined', category: '网络', dependencyLevel: 'A', wave: 2, keywords: ['mac', '生成'] },
  { key: 'ipv6-ula-generator', title: 'IPv6 私有地址生成器', labelKey: 'tools.item.ipv6-ula-generator.title', descKey: 'tools.item.ipv6-ula-generator.desc', description: 'MAC 生成 IPv6 ULA 私有地址段', icon: 'CloudServerOutlined', category: '网络', dependencyLevel: 'A', wave: 2, keywords: ['ipv6', 'ula'] },

  // —— 网页工具 ——
  { key: 'url-encoder', title: '网址编码/解码', labelKey: 'tools.item.url-encoder.title', descKey: 'tools.item.url-encoder.desc', description: 'URL 编码与解码双向转换', icon: 'LinkOutlined', category: '网页工具', dependencyLevel: 'A', wave: 2, keywords: ['url', '编码', '解码'] },
  { key: 'html-entities', title: 'HTML 特殊字符转换', labelKey: 'tools.item.html-entities.title', descKey: 'tools.item.html-entities.desc', description: 'HTML 实体转义与反转义', icon: 'CodeOutlined', category: '网页工具', dependencyLevel: 'A', wave: 3, keywords: ['html', '实体', '转义'] },
  { key: 'url-parser', title: '网址解析', labelKey: 'tools.item.url-parser.title', descKey: 'tools.item.url-parser.desc', description: 'URL 拆解为协议/主机/端口等字段', icon: 'PartitionOutlined', category: '网页工具', dependencyLevel: 'A', wave: 2, keywords: ['url', '解析'] },
  { key: 'device-information', title: '设备信息', labelKey: 'tools.item.device-information.title', descKey: 'tools.item.device-information.desc', description: '浏览器与屏幕系统信息一览', icon: 'MobileOutlined', category: '网页工具', dependencyLevel: 'A', wave: 4, keywords: ['设备', '浏览器'] },
  { key: 'basic-auth-generator', title: '登录认证信息生成', labelKey: 'tools.item.basic-auth-generator.title', descKey: 'tools.item.basic-auth-generator.desc', description: '用户名密码生成 Basic Auth 头', icon: 'UserSwitchOutlined', category: '网页工具', dependencyLevel: 'A', wave: 2, keywords: ['basic auth', '认证'] },
  { key: 'og-meta-generator', title: '网页分享卡片生成器', labelKey: 'tools.item.og-meta-generator.title', descKey: 'tools.item.og-meta-generator.desc', description: 'OG 标签生成与分享预览', icon: 'ShareAltOutlined', category: '网页工具', dependencyLevel: 'B', wave: 5, keywords: ['og', '分享卡片'] },
  { key: 'otp-generator', title: '动态密码生成器', labelKey: 'tools.item.otp-generator.title', descKey: 'tools.item.otp-generator.desc', description: 'TOTP 动态口令滚动生成', icon: 'SafetyCertificateOutlined', category: '网页工具', dependencyLevel: 'B', wave: 5, keywords: ['otp', '动态密码', '两步验证'] },
  { key: 'mime-types', title: '文件类型查询', labelKey: 'tools.item.mime-types.title', descKey: 'tools.item.mime-types.desc', description: 'MIME 类型对照速查', icon: 'FileUnknownOutlined', category: '网页工具', dependencyLevel: 'A', wave: 3, keywords: ['mime', '文件类型'] },
  { key: 'jwt-parser', title: '登录令牌解析', labelKey: 'tools.item.jwt-parser.title', descKey: 'tools.item.jwt-parser.desc', description: 'JWT 解码为 Header/Payload', icon: 'KeyOutlined', category: '网页工具', dependencyLevel: 'A', wave: 2, keywords: ['jwt', 'token', '解码'] },
  { key: 'keycode-info', title: '键盘按键代码查询', labelKey: 'tools.item.keycode-info.title', descKey: 'tools.item.keycode-info.desc', description: '按键监听展示 key/code/keyCode', icon: 'BorderInnerOutlined', category: '网页工具', dependencyLevel: 'A', wave: 4, keywords: ['键盘', 'keycode'] },
  { key: 'slugify-string', title: '字符串转网址格式', labelKey: 'tools.item.slugify-string.title', descKey: 'tools.item.slugify-string.desc', description: '字符串转 URL 友好 slug', icon: 'TagOutlined', category: '网页工具', dependencyLevel: 'A', wave: 1, keywords: ['slug', 'url'] },
  { key: 'html-wysiwyg-editor', title: '网页可视化编辑器', labelKey: 'tools.item.html-wysiwyg-editor.title', descKey: 'tools.item.html-wysiwyg-editor.desc', description: '富文本所见即所得编辑', icon: 'EditOutlined', category: '网页工具', dependencyLevel: 'B', wave: 5, keywords: ['富文本', '编辑器'] },
  { key: 'user-agent-parser', title: '浏览器版本信息查询', labelKey: 'tools.item.user-agent-parser.title', descKey: 'tools.item.user-agent-parser.desc', description: 'UA 解析浏览器/引擎/系统', icon: 'ChromeOutlined', category: '网页工具', dependencyLevel: 'B', wave: 4, keywords: ['user-agent', 'ua'] },
  { key: 'http-status-codes', title: '网页状态码查询', labelKey: 'tools.item.http-status-codes.title', descKey: 'tools.item.http-status-codes.desc', description: 'HTTP 状态码含义速查', icon: 'AlertOutlined', category: '网页工具', dependencyLevel: 'A', wave: 3, keywords: ['http', '状态码'] },
  { key: 'json-diff', title: 'JSON 差异比较', labelKey: 'tools.item.json-diff.title', descKey: 'tools.item.json-diff.desc', description: '双栏 JSON 结构化对比', icon: 'ForkOutlined', category: '网页工具', dependencyLevel: 'B', wave: 2, keywords: ['json', 'diff'] },
  { key: 'safelink-decoder', title: '安全链接解码器', labelKey: 'tools.item.safelink-decoder.title', descKey: 'tools.item.safelink-decoder.desc', description: 'Outlook SafeLink 等跳转链还原', icon: 'ExportOutlined', category: '网页工具', dependencyLevel: 'A', wave: 3, keywords: ['safelink', '跳转'] },

  // —— 开发工具 ——
  { key: 'random-port-generator', title: '随机端口生成器', labelKey: 'tools.item.random-port-generator.title', descKey: 'tools.item.random-port-generator.desc', description: '随机可用端口生成', icon: 'ThunderboltOutlined', category: '开发工具', dependencyLevel: 'A', wave: 1, keywords: ['端口', '随机'] },
  { key: 'crontab-generator', title: '定时任务表达式生成', labelKey: 'tools.item.crontab-generator.title', descKey: 'tools.item.crontab-generator.desc', description: 'cron 表达式生成/解析/下次执行', icon: 'ScheduleOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['cron', '定时', '表达式'] },
  { key: 'json-prettify', title: 'JSON 格式化', labelKey: 'tools.item.json-prettify.title', descKey: 'tools.item.json-prettify.desc', description: 'JSON 缩进美化', icon: 'MenuOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['json', '格式化'] },
  { key: 'json-minify', title: 'JSON 压缩', labelKey: 'tools.item.json-minify.title', descKey: 'tools.item.json-minify.desc', description: 'JSON 压缩为单行', icon: 'CompressOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['json', '压缩'] },
  { key: 'json-to-csv', title: 'JSON 转 CSV', labelKey: 'tools.item.json-to-csv.title', descKey: 'tools.item.json-to-csv.desc', description: 'JSON 转换为 CSV 表格', icon: 'FileExcelOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['json', 'csv'] },
  { key: 'markdown-table-to-csv', title: 'Markdown 表格转 CSV', labelKey: 'tools.item.markdown-table-to-csv.title', descKey: 'tools.item.markdown-table-to-csv.desc', description: 'MD 表格转 CSV', icon: 'TableOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['markdown', 'csv'] },
  { key: 'csv-tools', title: 'CSV 工具箱', labelKey: 'tools.item.csv-tools.title', descKey: 'tools.item.csv-tools.desc', description: 'CSV 预览/转 JSON/GBK 编码转换/分割', icon: 'DatabaseOutlined', category: '开发工具', dependencyLevel: 'B', wave: 2, keywords: ['csv', 'gbk', '编码'] },
  { key: 'sql-prettify', title: 'SQL 格式化', labelKey: 'tools.item.sql-prettify.title', descKey: 'tools.item.sql-prettify.desc', description: 'SQL 语句美化', icon: 'ConsoleSqlOutlined', category: '开发工具', dependencyLevel: 'B', wave: 5, keywords: ['sql', '格式化'] },
  { key: 'chmod-calculator', title: '文件权限计算器', labelKey: 'tools.item.chmod-calculator.title', descKey: 'tools.item.chmod-calculator.desc', description: 'rwx 勾选生成 chmod 命令', icon: 'LockOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['chmod', '权限'] },
  { key: 'docker-run-to-docker-compose-converter', title: 'Docker 命令转配置文件', labelKey: 'tools.item.docker-run-to-docker-compose-converter.title', descKey: 'tools.item.docker-run-to-docker-compose-converter.desc', description: 'docker run 转 compose.yml', icon: 'ShipOutlined', category: '开发工具', dependencyLevel: 'B', wave: 5, keywords: ['docker', 'compose'] },
  { key: 'xml-formatter', title: 'XML 格式化', labelKey: 'tools.item.xml-formatter.title', descKey: 'tools.item.xml-formatter.desc', description: 'XML 缩进美化', icon: 'FileTextOutlined', category: '开发工具', dependencyLevel: 'B', wave: 2, keywords: ['xml', '格式化'] },
  { key: 'yaml-prettify', title: 'YAML 格式化', labelKey: 'tools.item.yaml-prettify.title', descKey: 'tools.item.yaml-prettify.desc', description: 'YAML 缩进美化', icon: 'FileDoneOutlined', category: '开发工具', dependencyLevel: 'B', wave: 2, keywords: ['yaml', '格式化'] },
  { key: 'email-normalizer', title: '邮箱整理', labelKey: 'tools.item.email-normalizer.title', descKey: 'tools.item.email-normalizer.desc', description: '批量邮箱规范化去重', icon: 'MailOutlined', category: '开发工具', dependencyLevel: 'A', wave: 3, keywords: ['邮箱', '去重'] },
  { key: 'regex-tester', title: '正则表达式测试', labelKey: 'tools.item.regex-tester.title', descKey: 'tools.item.regex-tester.desc', description: '正则实时匹配与 flags 调试', icon: 'SearchOutlined', category: '开发工具', dependencyLevel: 'A', wave: 2, keywords: ['正则', 'regex'] },
  { key: 'regex-memo', title: '正则表达式速查表', labelKey: 'tools.item.regex-memo.title', descKey: 'tools.item.regex-memo.desc', description: '正则语法速查内容页', icon: 'ReadOutlined', category: '开发工具', dependencyLevel: 'E', wave: 3, keywords: ['正则', '速查'] },

  // —— 信息查询 ——
  { key: 'phone-parser-and-formatter', title: '电话号码解析', labelKey: 'tools.item.phone-parser-and-formatter.title', descKey: 'tools.item.phone-parser-and-formatter.desc', description: '号码归属/格式/E.164 解析', icon: 'PhoneOutlined', category: '信息查询', dependencyLevel: 'B', wave: 5, keywords: ['电话', '号码'] },
  { key: 'iban-validator-and-parser', title: '国际银行账号校验', labelKey: 'tools.item.iban-validator-and-parser.title', descKey: 'tools.item.iban-validator-and-parser.desc', description: 'IBAN 校验与结构解析', icon: 'AccountBookOutlined', category: '信息查询', dependencyLevel: 'A', wave: 5, keywords: ['iban', '银行'] }
]

/** 按 key 取工具（找不到返回 undefined） */
export const getToolByKey = (key: string) => TOOL_REGISTRY.find((t) => t.key === key)

/** 某分类下的工具列表（保持注册表顺序） */
export const getToolsByCategory = (category: ToolCategory) =>
  TOOL_REGISTRY.filter((t) => t.category === category)

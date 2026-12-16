// 简历主实体 (与后端 resume 表契约对齐: 序列化数据在 data 字段, 封面在 img 字段)
export interface Resume {
  id: string;            // 主键
  userId: string;        // 所属用户 (后端按 JWT 归属)
  title: string;         // 简历标题
  img?: string;          // 封面图 URL
  data: string;          // 序列化 JSON: store.toObject() 产出的 { content, themeConfig }
  isPublic?: number;     // 是否公开: 1公开 0私密
  createdAt: string;
  updatedAt: string;
}

// 核心内容结构
export interface ResumeContent {
  profile: ProfileData;
  educations: EducationItem[];
  experiences: ExperienceItem[];
  projects: ProjectItem[];
  awards: AwardItem[];
  skills: SkillItem[];
  // 模块排序（2026-11-17 清理：hidden 从未被消费，随死字段一并移除）
  layout: {
    order: string[]; // 模块 ID 列表
  };
}

// 渲染模式
export type RenderMode = 'normal' | 'markdown';

// Markdown 配置
export interface MarkdownConfig {
  padding: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  paragraphGap: number;
  heading: {
    h1: HeadingStyle;
    h2: HeadingStyle;
    h3: HeadingStyle;
    h4: HeadingStyle;
  };
  list: {
    indent: number;
    itemGap: number;
    bulletColor: string;
  };
  code: {
    background: string;
    borderRadius: number;
    padding: number;
    fontSize: number;
  };
  blockquote: {
    borderColor: string;
    borderWidth: number;
    background: string;
    padding: number;
  };
  link: {
    color: string;
    underline: boolean;
  };
  hr: {
    color: string;
    height: number;
    marginY: number;
  };
}

export interface HeadingStyle {
  fontSize: number;
  fontWeight: number;
  color: string;
  marginTop: number;
  marginBottom: number;
}

// 主题配置
export interface ThemeConfig {
  primaryColor: string; // 主题色（章节标题消费）：'#6366f1' 或 ColorPicker 产出的 rgba 串
  fontFamily: string;   // 完整 font-family 栈（预设与默认值见 constants/fonts.ts，勿存裸字体名）
  templateId: string;   // 'classic' | 'modern' | 'minimal'
  pagePadding?: number; // 画布页面内边距（px）
  blockPadding?: number; // 模块内边距（px）
  blockGap?: number; // 卡片间距（px）
  blockDividerEnabled?: boolean; // 是否显示块底部分隔线
  blockDividerWidth?: number; // 分隔线粗细（px）
  blockDividerColor?: string; // 分隔线颜色
  canvasZoom: number; // 画布缩放（0.3~2），编辑器视图状态，不随文档持久化
  // 教育经历模块样式
  educationLayout?: 'horizontal' | 'vertical'; // 横向或竖向排列
  // Markdown 样式配置
  markdownConfig: MarkdownConfig;
}

// 基础信息
export interface ProfileData {
  name: string;
  title: string; // 求职意向 / 职位
  email: string;
  phone: string;
  location?: string;
  avatar?: string;
  summary?: string; // 个人简介
  summaryRenderMode?: RenderMode; // 个人简介渲染模式
}

// 技能项
export interface SkillItem {
  id: string;
  name: string;
  renderMode: RenderMode;
  markdownStyle?: Partial<MarkdownConfig>;
}

// 教育经历
export interface EducationItem {
  id: string;
  school: string;
  degree: string;
  major: string;
  startDate: string;
  endDate: string;
  description?: string;
  renderMode: RenderMode;
  markdownStyle?: Partial<MarkdownConfig>;
}

// 工作经历
export interface ExperienceItem {
  id: string;
  company: string;
  position: string;
  startDate: string;
  endDate: string;
  description: string; // 富文本或多行文本
  renderMode: RenderMode;
  markdownStyle?: Partial<MarkdownConfig>;
}

// 项目经历
export interface ProjectItem {
  id: string;
  name: string;
  role: string;
  startDate: string;
  endDate: string;
  description: string;
  link?: string;
  renderMode: RenderMode;
  markdownStyle?: Partial<MarkdownConfig>;
}

// 获奖
export interface AwardItem {
  id: string;
  name: string;
  level?: string;
  org?: string;
  date?: string;
  detail?: string;
  renderMode: RenderMode;
  markdownStyle?: Partial<MarkdownConfig>;
}

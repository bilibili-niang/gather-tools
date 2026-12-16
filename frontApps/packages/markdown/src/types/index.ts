// Markdown 配置类型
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

// 组件 Props 类型
export interface MarkdownRenderProps {
  content: string;
  config: MarkdownConfig;
  className?: string;
}

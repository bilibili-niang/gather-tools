/**
 * tiptap-markdown storage 类型桥（2026-11-04 C07 类型清零）
 *
 * 背景：tiptap-markdown 0.9 的扩展未对 @tiptap/core 的 Storage 空接口做模块增强，
 * editor.storage.markdown 无类型可查。Storage 是 tiptap 官方留给扩展增强的空接口
 * （index.d.ts: `interface Storage {}`，已随包导出），此处按官方扩展惯例补桥，
 * 避免调用处以 as 断言取 storage。
 *
 * 适用范围：本项目唯一消费点是 blog/edit（编辑器恒挂 Markdown 扩展），故声明为必选键。
 */
import "@tiptap/core";

declare module "@tiptap/core" {
  interface Storage {
    markdown: {
      /** tiptap-markdown 扩展 options（MarkdownOptions，此处按 KV 形态承接） */
      options: Record<string, unknown>;
      /** 序列化当前文档为 markdown（tiptap-markdown 的核心 API） */
      getMarkdown(): string;
    };
  }
}

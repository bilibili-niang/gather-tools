/**
 * Word (.docx) 导出 (2026-11-17 编写打磨③)
 *
 * 从结构化 content 生成可被 Word/WPS 打开编辑的 .docx：基本信息 + 按 layout.order
 * 各模块（标题/条目 meta/描述段落）。样式近似即可——Word 的价值是可编辑与 ATS
 * 可解析，不追求与画布像素一致（需求 §5.3）。
 *
 * 描述类字段：markdown 模式剥语法（双星号粗体、# 标题、反引号代码、链接）转纯文本，
 * 按换行与 "- " 列表项分段；常规模式按换行分段。
 */
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType } from 'docx'
import type { ResumeContent, RenderMode } from '../types/resume'

/** Markdown 剥语法转纯文本（不引入解析器，简历描述语法子集足够） */
const stripMarkdown = (text: string): string =>
  text
    .replace(/^#{1,6}\s+/gm, '') // ATX 标题
    .replace(/\*\*(.+?)\*\*/g, '$1') // 粗体
    .replace(/\*(.+?)\*/g, '$1') // 斜体
    .replace(/`(.+?)`/g, '$1') // 行内代码
    .replace(/\[(.+?)\]\((.+?)\)/g, '$1') // 链接保留文字
    .replace(/^\s*[-*+]\s+/gm, '') // 列表项符号（每行已独立成段）
    .replace(/^\s*>\s+/gm, '') // 引用符

/** 描述文本 → 段落数组（换行分段；markdown 模式先剥语法） */
const descParagraphs = (text: string | undefined, mode: RenderMode | undefined, bullet = false): Paragraph[] => {
  if (!text || !text.trim()) return []
  const src = mode === 'markdown' ? stripMarkdown(text) : text
  return src
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean)
    .map(l => new Paragraph({
      spacing: { after: 60 },
      children: [new TextRun({ text: bullet ? `• ${l}` : l })]
    }))
}

const metaLine = (parts: (string | undefined)[]): Paragraph | null => {
  const line = parts.filter(Boolean).join(' | ')
  if (!line) return null
  return new Paragraph({
    spacing: { after: 20 },
    children: [new TextRun({ text: line, bold: true })]
  })
}

const dateLine = (start?: string, end?: string): Paragraph | null => {
  const line = [start, end].filter(Boolean).join(' - ')
  if (!line) return null
  return new Paragraph({
    spacing: { after: 40 },
    children: [new TextRun({ text: line, italics: true, size: 20, color: '666666' })]
  })
}

const sectionTitle = (text: string): Paragraph =>
  new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 240, after: 120 }, children: [new TextRun({ text })] })

/**
 * 生成简历 docx 的 Blob。
 * @param title 简历标题（文档标题）
 * @param content 结构化内容（store.toObject().content）
 */
export async function buildResumeDocx(title: string, content: ResumeContent): Promise<Blob> {
  const children: Paragraph[] = []

  // ---- 文档标题 ----
  children.push(new Paragraph({
    heading: HeadingLevel.TITLE,
    alignment: AlignmentType.CENTER,
    children: [new TextRun({ text: title || 'Resume' })]
  }))

  // ---- 基本信息 ----
  const p = content.profile
  if (p.name || p.phone || p.email || p.summary) {
    if (p.name) {
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 120, after: 40 },
        children: [new TextRun({ text: p.name, bold: true, size: 32 })]
      }))
    }
    const contact = [p.title, p.phone, p.email, p.location].filter(Boolean).join('  |  ')
    if (contact) {
      children.push(new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 80 },
        children: [new TextRun({ text: contact, size: 20, color: '444444' })]
      }))
    }
    children.push(...descParagraphs(p.summary, p.summaryRenderMode))
  }

  // ---- 各模块（按 layout.order；awards 不在 order 但有数据时补在末尾，与画布 buildFlow 同口径） ----
  const order = [...content.layout.order]
  const awards = content.awards || []
  if (!order.includes('awards') && awards.length) order.push('awards')

  const MODULE_LABEL: Record<string, string> = {
    profile: '', educations: '教育经历', experiences: '工作经历', projects: '项目经历',
    skills: '专业技能', awards: '获奖', award: '获奖'
  }

  for (const key of order) {
    if (key === 'profile') continue
    const data = (content as unknown as Record<string, unknown>)[key]
    if (!Array.isArray(data) || !data.length) continue
    const label = MODULE_LABEL[key]
    if (!label) continue
    children.push(sectionTitle(label))

    for (const raw of data as Array<Record<string, unknown>>) {
      if (key === 'educations') {
        children.push(metaLine([raw.school as string, raw.major as string, raw.degree as string]) ?? new Paragraph({ text: '' }))
        children.push(dateLine(raw.startDate as string, raw.endDate as string) ?? new Paragraph({ text: '' }))
        children.push(...descParagraphs(raw.description as string, raw.renderMode as RenderMode))
      } else if (key === 'experiences') {
        children.push(metaLine([raw.company as string, raw.position as string]) ?? new Paragraph({ text: '' }))
        children.push(dateLine(raw.startDate as string, raw.endDate as string) ?? new Paragraph({ text: '' }))
        children.push(...descParagraphs(raw.description as string, raw.renderMode as RenderMode, true))
      } else if (key === 'projects') {
        children.push(metaLine([raw.name as string, raw.role as string]) ?? new Paragraph({ text: '' }))
        children.push(dateLine(raw.startDate as string, raw.endDate as string) ?? new Paragraph({ text: '' }))
        const link = raw.link ? `链接: ${raw.link}` : ''
        if (link) children.push(new Paragraph({ spacing: { after: 40 }, children: [new TextRun({ text: link, color: '0563C1' })] }))
        children.push(...descParagraphs(raw.description as string, raw.renderMode as RenderMode, true))
      } else if (key === 'skills') {
        // 技能逐条成段（SkillItem.name；markdown 模式剥语法）
        children.push(...descParagraphs(raw.name as string, raw.renderMode as RenderMode, true))
      } else if (key === 'awards' || key === 'award') {
        children.push(metaLine([raw.name as string, raw.level as string]) ?? new Paragraph({ text: '' }))
        children.push(metaLine([raw.org as string, raw.date as string]) ?? new Paragraph({ text: '' }))
        children.push(...descParagraphs(raw.detail as string, raw.renderMode as RenderMode))
      }
      // 条目间空行
      children.push(new Paragraph({ text: '', spacing: { after: 60 } }))
    }
  }

  const doc = new Document({ sections: [{ children }] })
  // Packer.toBlob 浏览器端可用（docx 纯 JS，无原生依赖）
  return Packer.toBlob(doc)
}

/**
 * PDF 导出（2026-11-19 自编辑页 confirmExport 抽取，公开分享页复用）
 *
 * 逐页截图 .a4-page → pdf-lib 组装标准 A4 PDF（每页 794×1123px ≈ 210×297mm）。
 * 图片型产物：版式像素级保真、文字不腰斩；文字不可选中（文字层走浏览器打印通道，
 * 双通道语义见 .docs/11-17/简历样式与导出补全需求.md）。
 *
 * 调用方职责：选好节点数组（document.querySelectorAll('.a4-pages .a4-page')）、
 * 导出前复位画布缩放（canvasZoom→1）、加/删 body.exporting-pdf 类——本 util 只做
 * 「节点数组 → 触发下载」这一段，不含任何视图状态。
 */
import { PDFDocument } from 'pdf-lib'
import { toPng } from 'html-to-image'

export interface ExportResumePdfOptions {
  /** A4 页节点数组（.a4-pages .a4-page）；空数组抛错「未找到画布页面」 */
  nodes: HTMLElement[]
  /** 截图倍率：low=1.5 / normal=2 / high=3（与编辑器画质弹窗三档一致） */
  pixelRatio?: number
  /** 下载文件名（建议 `${title}.pdf`） */
  filename: string
  /** 逐页进度回调（编辑器弹「第 X / Y 页」，公开页可不接） */
  onProgress?: (done: number, total: number) => void
}

/** 逐页截图组装 PDF 并触发浏览器下载；失败向上抛错（调用方决定提示口径） */
export async function exportResumePdf(options: ExportResumePdfOptions): Promise<void> {
  const { nodes, pixelRatio = 2, filename, onProgress } = options
  if (!nodes.length) throw new Error('未找到画布页面')
  onProgress?.(0, nodes.length)

  const pdf = await PDFDocument.create()
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    const dataUrl = await toPng(node, { cacheBust: true, pixelRatio, style: { boxShadow: 'none', margin: '0' } })
    const pngBytes = await fetch(dataUrl).then((r) => r.arrayBuffer())
    const img = await pdf.embedPng(pngBytes)
    const wPt = node.offsetWidth * 0.75
    const hPt = node.offsetHeight * 0.75
    const page = pdf.addPage([wPt, hPt])
    page.drawImage(img, { x: 0, y: 0, width: wPt, height: hPt })
    onProgress?.(i + 1, nodes.length)
  }
  const bytes = await pdf.save()
  const blob = new Blob([bytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

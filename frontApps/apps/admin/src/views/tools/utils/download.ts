/**
 * tools 本地内容下载（blob/dataURL → a[download]）
 *
 * 收敛自六工具页各自手写的 anchor 样板（2026-10-22 重复造轮子审查）。
 * 与 @pkg/core downloadFile（远程 URL 下载，带 toast/文件名启发式）分工不同。
 */

/** Blob 下载（自动 createObjectURL + revoke） */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

/** 文本下载（默认纯文本 UTF-8，可传 mime 覆盖） */
export const downloadText = (
  text: string,
  filename: string,
  mime = 'text/plain;charset=utf-8',
): void => downloadBlob(new Blob([text], { type: mime }), filename)

/** dataURL 下载（canvas.toDataURL 产物等） */
export function downloadDataUrl(dataUrl: string, filename: string): void {
  const anchor = document.createElement('a')
  anchor.href = dataUrl
  anchor.download = filename
  anchor.click()
}

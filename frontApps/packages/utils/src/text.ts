import { ref } from 'vue'

// 注意:为避免与 @pkg/ui 形成 ESM 循环依赖,这里改为函数内 dynamic import,
// 模块加载时不再触发反向依赖
const getMessage = () => import('@pkg/ui').then((m) => m.message)

/**
 * 剪贴板写入（静默）：优先 async Clipboard API，
 * 非安全上下文（http/非 localhost）降级 execCommand；返回是否成功，提示语义交给调用方
 */
export const writeClipboard = async (content: string): Promise<boolean> => {
  if (!content) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(content)
      return true
    }
  } catch {
    // 落入降级
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = content
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

/** 复制文本并按结果 toast（成功文案可自定义，失败统一提示手动复制） */
export const copyText = async (content: string, successMsg?: string): Promise<boolean> => {
  const ok = await writeClipboard(content)
  const message = await getMessage()
  if (ok) message.success(successMsg || '复制成功')
  else message.warning('复制失败，请手动选择内容复制')
  return ok
}

export function useCopy() {
  const snackbar = ref(false)
  const snackbarText = ref('')
  const snackbarTimeout = ref(2000)

  const copy = async (text: string) => {
    const ok = await writeClipboard(text)
    snackbarText.value = ok ? '已复制到剪贴板' : '复制失败'
    snackbar.value = true
    return ok
  }

  return { copy, snackbar, snackbarText, snackbarTimeout }
}

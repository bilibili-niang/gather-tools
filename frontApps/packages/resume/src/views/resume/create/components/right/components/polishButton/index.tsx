import { defineComponent, ref } from 'vue'
import { message } from '@pkg/ui'
import { $resumeAiPolish } from '@pkg/core'

/**
 * 描述字段 AI 润色按钮（2026-11-12 扩展②）
 *
 * 无状态小按钮：点击拿当前文本调 /resume-ai/polish（glm 通道），
 * 成功替换 onUpdate:value，失败原文不动。按钮级 loading 由本地 ref 驱动。
 */
export default defineComponent({
  name: 'resume-ai-polish-btn',
  props: {
    value: { type: String, default: '' },
    fieldType: { type: String, default: '' },
    onUpdateValue: { type: Function, default: null }
  },
  setup(props) {
    const polishing = ref(false)
    const onPolish = async () => {
      if (polishing.value) return
      const text = String(props.value || '').trim()
      if (!text) {
        message.warning('请先填写内容再润色')
        return
      }
      polishing.value = true
      try {
        const res: any = await $resumeAiPolish(text, props.fieldType)
        if (!res?.success) {
          message.error(res?.msg || '润色失败')
          return
        }
        const polished = String(res?.data?.text || '')
        if (!polished) {
          message.warning('AI 未返回内容')
          return
        }
        props.onUpdateValue?.(polished)
        message.success('已润色, 不满意可手动改回')
      } catch (e: any) {
        message.error(e?.response?.data?.msg || e?.message || '润色失败')
      } finally {
        polishing.value = false
      }
    }
    return () => (
      <button
        type="button"
        class="ai-polish-btn"
        disabled={polishing.value}
        title="AI 润色"
        onClick={onPolish}
      >
        {polishing.value ? '润色中...' : 'AI 润色'}
      </button>
    )
  }
})

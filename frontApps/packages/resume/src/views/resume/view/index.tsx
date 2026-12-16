import './index.scss'
import { defineComponent, nextTick, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { Button, Icon, message } from '@pkg/ui'
import { $resumeView, $resumeAiSummary, formatDate } from '@pkg/core'
import { useResumeStore } from '@pkg/resume'
import { exportResumePdf } from '../../../utils/exportPdf'
import Render from '../create/components/render'

/**
 * 公开分享页（2026-11-12 扩展①公开分享）
 *
 * 路由 /resume/view/:id，免登录（requiresAuth: false），仅 isPublic=1 的简历可见
 * （后端统一 404 防枚举）。只读复用编辑器 Render：reset + fromJSON 灌数据，
 * 交互禁用走容器 .resume-view-page 级 CSS（pointer-events 与控件隐藏）。
 */
export default defineComponent({
  name: 'resume-view-page',
  setup() {
    const route = useRoute()
    const store = useResumeStore()
    const id = String(route.params.id || '')
    const loading = ref(true)
    const notFound = ref(false)
    const viewCount = ref(0)
    const updatedAt = ref('')

    onMounted(async () => {
      try {
        const res: any = await $resumeView(id)
        if (!res?.success) {
          notFound.value = true
          return
        }
        store.reset()
        store.fromJSON(res.data?.data || '{}')
        viewCount.value = Number(res.data?.viewCount || 0)
        updatedAt.value = String(res.data?.updatedAt || '')
        if (res.data?.title) document.title = `${res.data.title} | 攒点工具`
      } catch {
        notFound.value = true
      } finally {
        loading.value = false
      }
    })

    const onCopyLink = async () => {
      try {
        await navigator.clipboard.writeText(window.location.href)
        message.success('链接已复制')
      } catch {
        message.error('复制失败, 请手动复制地址栏链接')
      }
    }

    // 下载 PDF（2026-11-19）：复用编辑页截图型导出（utils/exportPdf）——版式像素级保真、
    // 文字不腰斩；浏览器打印（下方「文字版 PDF」）分页由排版引擎决定，边界内容可能被切割，
    // 两通道并存语义与编辑器一致（.docs/11-17/简历样式与导出补全需求.md §2.2）。
    // store.fromJSON 已把 canvasZoom 强制复位 100%（视图态不入文档），无需再复位。
    const exportingPdf = ref(false)
    const onDownloadPdf = async () => {
      if (exportingPdf.value) return
      exportingPdf.value = true
      try {
        await nextTick()
        document.body.classList.add('exporting-pdf')
        const nodes = Array.from(document.querySelectorAll('.a4-pages .a4-page')) as HTMLElement[]
        await exportResumePdf({ nodes, pixelRatio: 2, filename: `${document.title.split(' | ')[0] || 'resume'}.pdf` })
        message.success('PDF 已下载')
      } catch (e: any) {
        message.error(e?.message || '下载失败')
      } finally {
        document.body.classList.remove('exporting-pdf')
        exportingPdf.value = false
      }
    }

    // AI 摘要折叠条 (2026-11-12 扩展②): 默认收起, 首次展开时懒加载
    const summaryExpanded = ref(false)
    const summaryLoading = ref(false)
    const summaryText = ref('')
    const summaryError = ref('')
    const onToggleSummary = async () => {
      summaryExpanded.value = !summaryExpanded.value
      if (!summaryExpanded.value || summaryText.value || summaryLoading.value) return
      summaryLoading.value = true
      summaryError.value = ''
      try {
        const res: any = await $resumeAiSummary(id)
        if (!res?.success) {
          summaryError.value = res?.msg || '生成失败'
          return
        }
        const d = res.data
        summaryText.value = String(typeof d === 'string' ? d : d?.summary || d?.text || '')
        if (!summaryText.value) summaryError.value = 'AI 未返回内容'
      } catch (e: any) {
        summaryError.value = e?.response?.data?.msg || e?.message || '生成失败'
      } finally {
        summaryLoading.value = false
      }
    }

    return () => (
      <div class="resume-view-page">
        <header class="resume-view-page__bar">
          <div class="bar-left">
            <Icon name="box" />
            <span class="bar-title">在线简历</span>
            {viewCount.value > 0 && <span class="bar-meta">{viewCount.value} 次浏览</span>}
          </div>
          <div class="bar-right">
            <Button variant="text" onClick={onCopyLink}>复制链接</Button>
            <Button variant="text" loading={exportingPdf.value} onClick={onDownloadPdf}>下载 PDF</Button>
            <Button variant="text" onClick={() => window.print()}>文字版 PDF（打印）</Button>
          </div>
        </header>
        {loading.value && (
          <div class="resume-view-page__state">
            <span class="spinner" />
            <span>加载中...</span>
          </div>
        )}
        {!loading.value && notFound.value && (
          <div class="resume-view-page__state">
            <div class="state-title">简历不存在或未公开</div>
            <div class="state-hint">链接可能已失效, 或作者已关闭公开分享</div>
          </div>
        )}
        {!loading.value && !notFound.value && (
          <div class="resume-view-page__stage">
            <div class="ai-summary-collapse" data-expanded={summaryExpanded.value ? '1' : '0'}>
              <button type="button" class="ai-summary-collapse__head" onClick={onToggleSummary}>
                <span class="ai-summary-collapse__tag">AI 概要</span>
                <span class="ai-summary-collapse__hint">
                  {summaryLoading.value ? '生成中...' : summaryExpanded.value ? '收起' : '展开查看 AI 生成的简历概要'}
                </span>
                <Icon name={summaryExpanded.value ? 'arrow-up' : 'arrow-down'} />
              </button>
              {summaryExpanded.value && (
                <div class="ai-summary-collapse__body">
                  {summaryError.value ? (
                    <span class="ai-summary-collapse__error">{summaryError.value}</span>
                  ) : summaryLoading.value ? (
                    <span class="ai-summary-collapse__loading"><span class="spinner" />AI 正在阅读简历并生成概要...</span>
                  ) : (
                    <p class="ai-summary-collapse__text">{summaryText.value}</p>
                  )}
                </div>
              )}
            </div>
            <div class="a4-canvas-wrapper">
              <Render />
            </div>
            <footer class="resume-view-page__footer">
              由 攒点工具 提供在线简历服务{updatedAt.value ? ` · 更新于 ${formatDate(updatedAt.value.slice(0, 19).replace('T', ' '))}` : ''}
            </footer>
          </div>
        )}
      </div>
    )
  }
})

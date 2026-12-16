import './index.scss'
import { defineComponent, onMounted, onBeforeUnmount, ref, computed, watch, nextTick } from 'vue'
import Center from './components/center'
import Left from './components/left'
import Right from './components/right'
import { useResumeStore } from '@pkg/resume'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { $resumeDetail, $resumeCreate, $resumeUpdate, $resumeShareToggle, $resumeAiSummary, useUserStore } from '@pkg/core'
import { Button, Icon, Input, message, Modal, Switch, Tooltip } from '@pkg/ui'
import { toPng } from 'html-to-image'
import { formatDate } from '@pkg/core'
import { buildResumeDocx } from '../../../utils/exportDocx'
import { exportResumePdf } from '../../../utils/exportPdf'

/** 本地草稿读写 (2026-11-12 交互优化②): localStorage 键含版本号, 结构升级换版本整体失效 */
const DRAFT_PREFIX = 'resume:draft:v1'
const draftKey = (userId: string, resumeId: string) => `${DRAFT_PREFIX}:${userId}:${resumeId || 'new'}`
const writeDraft = (key: string, payload: { title: string; data: unknown }) => {
  try {
    localStorage.setItem(key, JSON.stringify({ ...payload, savedAt: Date.now() }))
  } catch { /* localStorage 满/禁用: 草稿为增强能力, 静默跳过 */ }
}
const readDraft = (key: string): { title: string; data: any; savedAt: number } | null => {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed?.data) throw new Error('bad draft')
    return parsed
  } catch {
    localStorage.removeItem(key)
    return null
  }
}
const removeDraft = (key: string) => {
  try { localStorage.removeItem(key) } catch { /* 同上 */ }
}

export default defineComponent({
  name: 'resume-create-page',
  setup() {
    const store = useResumeStore()
    const route = useRoute()
    const router = useRouter()
    const id = String(route.query.id || '')
    const title = ref('未命名简历')
    const saving = ref(false)
    const qualityModal = ref(false)
    const exporting = ref(false)
    const quality = ref<'low'|'normal'|'high'>('normal')
    // 公开分享状态 (2026-11-12 扩展①): 仅已保存简历可开关; Switch onChange 支持 async 自动 loading
    const isPublic = ref(false)
    // 简历语言 (2026-11-12 扩展⑨多语言): 仅新建态可选; 已有简历语言不在此改
    const lang = ref<'zh' | 'en'>('zh')

    // AI 概要折叠条 (2026-11-20): 复用分享页同一接口, 后端按 id+updatedAt 缓存, 零额外 LLM 消耗
    const summaryExpanded = ref(false)
    const summaryLoading = ref(false)
    const summaryText = ref('')
    const summaryError = ref('')
    const onToggleSummary = async () => {
      if (!store.resumeId) return // 新建态无 id, 不可生成
      summaryExpanded.value = !summaryExpanded.value
      if (!summaryExpanded.value || summaryText.value || summaryLoading.value) return
      summaryLoading.value = true
      summaryError.value = ''
      try {
        const res: any = await $resumeAiSummary(store.resumeId)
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

    // 未保存修改守卫 (2026-11-12): 加载完成后再武装脏标记, 避免初始加载误报
    const dirty = ref(false)
    let armed = false
    // 草稿自动写 (2026-11-12 交互优化②): armed 后防抖 3s 落 localStorage
    let draftTimer: ReturnType<typeof setTimeout> | null = null
    const scheduleDraft = () => {
      if (!armed || !dirty.value) return
      if (draftTimer) clearTimeout(draftTimer)
      draftTimer = setTimeout(() => {
        const uid = String(useUserStore().userInfo?.id || '')
        if (!uid) return
        writeDraft(draftKey(uid, store.resumeId || ''), { title: title.value, data: store.toObject() })
      }, 3000)
    }
    watch(
      () => JSON.stringify(store.toObject()) + '|' + title.value,
      () => {
        if (armed) {
          dirty.value = true
          scheduleDraft()
          scheduleHistory()
          scheduleAutoSave()
        }
      }
    )
    // 历史入栈防抖 (2026-11-17 编写打磨②): 连续输入 600ms 稳定后提交一步;
    // store.commitHistory 以「当前===基线」判空, undo/redo 恢复引发的本 watch 自然空转
    let historyTimer: ReturnType<typeof setTimeout> | null = null
    function scheduleHistory() {
      if (!armed) return
      if (historyTimer) clearTimeout(historyTimer)
      historyTimer = setTimeout(() => store.commitHistory(), 600)
    }
    // ---- 服务端自动保存 (2026-11-17 编写打磨④) ----
    // 仅已保存简历 (有 resumeId): 编辑停顿 10s 静默 update; 成功清脏+清草稿+toolbar 短提示;
    // 失败提示一次并保持脏 (同一失败周期只提示, 下次编辑停顿再试); 新建态不自动建记录 (防列表垃圾)。
    // 不传 img: 缩略图仅手动保存回写, 避免自动保存每次截图。与手动保存共用 saving 互斥。
    let autoSaveTimer: ReturnType<typeof setTimeout> | null = null
    let autoSaveWarned = false // 同一失败周期只提示一次, 成功后复位
    const autoSaveHint = ref('') // toolbar 显示「已自动保存 HH:mm」, 空串不显示
    let autoSaveHintTimer: ReturnType<typeof setTimeout> | null = null
    function scheduleAutoSave() {
      if (!armed || !dirty.value || !store.resumeId || saving.value) return
      if (autoSaveTimer) clearTimeout(autoSaveTimer)
      autoSaveTimer = setTimeout(runAutoSave, 10_000)
    }
    async function runAutoSave() {
      if (!store.resumeId || !dirty.value || saving.value) return
      saving.value = true
      try {
        const res: any = await $resumeUpdate(store.resumeId, { data: store.toObject(), title: title.value })
        if (!res?.success) throw new Error(res?.msg || '自动保存失败')
        autoSaveWarned = false
        await clearDirty()
        settleDraftAfterSave()
        const d = new Date()
        autoSaveHint.value = `已自动保存 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
        if (autoSaveHintTimer) clearTimeout(autoSaveHintTimer)
        autoSaveHintTimer = setTimeout(() => { autoSaveHint.value = '' }, 3000)
      } catch (e: any) {
        if (!autoSaveWarned) {
          autoSaveWarned = true
          message.warning('自动保存失败，请手动保存')
        }
      } finally {
        saving.value = false
      }
    }
    const armDirty = async () => {
      await nextTick()
      dirty.value = false
      armed = true
      store.resetHistory() // 历史基线 = 载入完成时的状态 (2026-11-17 ②)
    }
    // 保存成功后清脏: 等 watch 回调 flush 完再清 (如 create 的 setResumeId 会触发一次), 守卫保持武装
    const clearDirty = async () => {
      await nextTick()
      dirty.value = false
    }
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirty.value) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    // 快捷键 (2026-11-17 编写打磨②): Ctrl/Cmd+Z 撤销、Ctrl/Cmd+Shift+Z 或 Ctrl+Y 重做、
    // Ctrl/Cmd+S 保存 (preventDefault 浏览器保存弹窗)。
    // 焦点在 input/textarea/contenteditable 内不拦截 Ctrl+Z——浏览器原生文本撤销优先;
    // Ctrl+S 始终拦截。输入框内的文本级撤销与栈级撤销互不干扰。
    const isEditableTarget = (t: EventTarget | null) => {
      const el = t as HTMLElement | null
      if (!el || !el.tagName) return false
      const tag = el.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable === true
    }
    const onKeydown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 's') {
        e.preventDefault()
        if (!saving.value) void onSave()
        return
      }
      if (isEditableTarget(e.target)) return // 输入框内 Ctrl+Z 走原生
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault()
        store.undo()
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault()
        store.redo()
      }
    }
    // 站内路由脏守卫 (2026-11-12 交互优化①): beforeunload 只拦刷新/关窗, 站内导航走这里。
    // 实现约束: 守卫内同步返回 false 中断导航 (在守卫里 await 弹窗会导致并发导航排队叠窗),
    // 用户确认离开后按被中断的目标路由重新发起跳转。
    let pendingLeaveTo: string | null = null
    onBeforeRouteLeave((to) => {
      if (!dirty.value) return true
      if (pendingLeaveTo) return false
      pendingLeaveTo = to.fullPath
      Modal.confirm({
        title: '离开当前页面?',
        maskClosable: false,
        autoFocusButton: 'cancel',
        okText: '离开',
        okType: 'danger',
        cancelText: '继续编辑',
        content: '当前有未保存的修改, 离开后将丢失。',
        onOk: () => {
          dirty.value = false
          const target = pendingLeaveTo
          pendingLeaveTo = null
          router.push(target || '/resume/home')
        },
        onCancel: () => {
          pendingLeaveTo = null
        }
      })
      return false
    })

    const loadOrReset = async (rid: string) => {
      let serverUpdatedAt = ''
      if (rid) {
        try {
          const res: any = await $resumeDetail(rid)
          if (!res?.success) {
            // 详情 404/无权: 提示并回首页, 不进入编辑态 (2026-11-12 边界场景)
            message.error(res?.msg || '简历不存在或无权访问')
            store.reset()
            title.value = '未命名简历'
            router.replace('/resume/home')
            return
          }
          store.reset()
          store.fromJSON(res?.data?.data || '{}')
          store.setResumeId(String(res?.data?.id || rid))
          title.value = res?.data?.title || title.value
          serverUpdatedAt = res?.data?.updatedAt || ''
          isPublic.value = Number(res?.data?.isPublic || 0) === 1
        } catch (e: any) {
          message.error(e?.response?.data?.msg || e?.message || '加载失败')
          store.reset()
          router.replace('/resume/home')
          return
        }
      } else {
        store.reset()
        title.value = '未命名简历'
        lang.value = 'zh'
      }
      // 草稿检测 (2026-11-12 交互优化②): 服务端加载完成后比对本地草稿
      await armDirty()
      const uid = String(useUserStore().userInfo?.id || '')
      if (!uid) return
      const key = draftKey(uid, rid)
      const draft = readDraft(key)
      if (draft && (!serverUpdatedAt || draft.savedAt > new Date(serverUpdatedAt).getTime())) {
        const when = formatDate(new Date(draft.savedAt).toISOString().slice(0, 19).replace('T', ' '))
        Modal.confirm({
          title: '检测到未保存的草稿',
          maskClosable: false,
          autoFocusButton: 'cancel',
          okText: '恢复草稿',
          cancelText: '丢弃',
          content: `草稿保存于 ${when}, 是否恢复?`,
          onOk: () => {
            store.fromJSON(draft.data)
            if (draft.title) title.value = draft.title
            dirty.value = true
            message.success('已恢复草稿, 保存后生效')
          },
          onCancel: () => removeDraft(key)
        })
      }
    }
    onMounted(async () => {
      window.addEventListener('beforeunload', onBeforeUnload)
      window.addEventListener('keydown', onKeydown) // 快捷键 (2026-11-17 ②)
      // 移动端断点监听 (2026-11-12 扩展⑦): 与 CSS 768 断点一致
      mql = window.matchMedia('(max-width: 768px)')
      onMqlChange(mql)
      mql.addEventListener('change', onMqlChange)
      await loadOrReset(id)
    })
    onBeforeUnmount(() => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      window.removeEventListener('keydown', onKeydown)
      if (draftTimer) clearTimeout(draftTimer)
      if (historyTimer) clearTimeout(historyTimer)
      if (autoSaveTimer) clearTimeout(autoSaveTimer)
      if (autoSaveHintTimer) clearTimeout(autoSaveHintTimer)
      mql?.removeEventListener?.('change', onMqlChange)
    })
    // 保存成功后清理草稿 (2026-11-12 交互优化②): update 清稿; create 拿到 id 后把 :new 草稿迁键清除
    const settleDraftAfterSave = (newId?: string) => {
      const uid = String(useUserStore().userInfo?.id || '')
      if (!uid) return
      if (newId) {
        removeDraft(draftKey(uid, ''))
        removeDraft(draftKey(uid, newId))
      } else {
        removeDraft(draftKey(uid, store.resumeId || ''))
      }
    }
    // 保存/创建: 必判 success, 失败给真实原因且不给成功提示 (2026-11-12 假成功修复)
    // 真实缩略图 (2026-11-12 交互优化③): 保存成功后清选中态再对第一页低倍率截图, fire-and-forget 回写 img
    const captureThumb = async (): Promise<string | null> => {
      store.setActiveModule(null, null)
      await nextTick()
      const node = document.querySelector('.a4-pages .a4-page') as HTMLElement | null
      if (!node) return null
      const dataUrl = await toPng(node, { cacheBust: true, pixelRatio: 0.3, style: { boxShadow: 'none', margin: '0' } })
      return dataUrl
    }
    const backfillThumb = async (rid: string) => {
      try {
        const thumb = await captureThumb()
        if (!thumb) return
        await $resumeUpdate(rid, { img: thumb })
      } catch (e) {
        // 缩略图属增强能力: 失败仅记录, 不弹错不回滚保存
        console.error('[resume] 缩略图生成/回写失败(不影响保存):', e)
      }
    }
    const onSave = async () => {
      if (saving.value) return
      saving.value = true
      try {
        const payload = { data: store.toObject(), img: '', title: title.value }
        if (store.resumeId) {
          const res: any = await $resumeUpdate(store.resumeId, payload)
          if (!res?.success) {
            message.error(res?.msg || '保存失败')
            return
          }
          settleDraftAfterSave()
          await clearDirty()
          message.success('已保存修改')
          void backfillThumb(store.resumeId)
        } else {
          const res: any = await $resumeCreate({ ...payload, lang: lang.value })
          if (!res?.success) {
            message.error(res?.msg || '创建失败')
            return
          }
          const newId = res?.data?.id ? String(res.data.id) : undefined
          if (newId) store.setResumeId(newId)
          settleDraftAfterSave(newId)
          await clearDirty()
          message.success('已创建并保存')
          if (newId) void backfillThumb(newId)
        }
      } catch (e: any) {
        message.error(e?.response?.data?.msg || e?.message || '保存失败')
      } finally {
        saving.value = false
      }
    }
    const onNew = async () => {
      if (saving.value) return
      saving.value = true
      try {
        const res: any = await $resumeCreate({ data: store.toObject(), img: '', title: title.value, lang: lang.value })
        if (!res?.success) {
          message.error(res?.msg || '新建失败')
          return
        }
        const newId = String(res?.data?.id || '')
        if (newId) {
          store.setResumeId(newId)
          await router.replace({ query: { id: newId } })
          settleDraftAfterSave(newId)
          await clearDirty()
          message.success('已创建新简历')
        }
      } catch (e: any) {
        message.error(e?.response?.data?.msg || e?.message || '新建失败')
      } finally {
        saving.value = false
      }
    }
    const onExportPdf = () => {
      qualityModal.value = true
    }
    // 公开分享开关 (2026-11-12 扩展①): Switch onChange 为 async 时封装层自动置 loading,
    // 失败抛错回滚 UI 态; 开启时复制分享链接到剪贴板
    const onShareToggle = async (checked: any) => {
      const rid = store.resumeId
      if (!rid) {
        message.warning('请先保存简历后再开启分享')
        return
      }
      const next: 0 | 1 = checked ? 1 : 0
      const res: any = await $resumeShareToggle(rid, next)
      if (!res?.success) {
        message.error(res?.msg || '切换失败')
        throw new Error(res?.msg || '切换失败')
      }
      isPublic.value = next === 1
      message.success(next === 1 ? '已开启公开分享' : '已关闭公开分享')
      if (next === 1) {
        const link = `${window.location.origin}/resume/view/${rid}`
        try {
          await navigator.clipboard.writeText(link)
          message.info('分享链接已复制到剪贴板')
        } catch {
          message.info(`分享链接: ${link}`)
        }
      }
    }
    // 导出进度态 (2026-11-12 交互优化④)
    const exportProgress = ref<{ done: number; total: number }>({ done: 0, total: 0 })
    const confirmExport = async () => {
      qualityModal.value = false
      store.setActiveModule(null, null)
      exporting.value = true
      // 导出进度 (2026-11-12 交互优化④): 逐页更新"第 X / Y 页", 完成成功 toast, 失败提示原因
      exportProgress.value = { done: 0, total: 0 }
      // 导出按 100% 版式截取：临时复位画布缩放，结束后恢复
      const prevZoom = store.themeConfig.canvasZoom
      store.updateTheme({ canvasZoom: 1 })
      const pixelRatio = quality.value === 'high' ? 3 : quality.value === 'low' ? 1.5 : 2
      try {
        await nextTick()
        document.body.classList.add('exporting-pdf')
        // 多页 A4：逐页截图组装标准 PDF（2026-11-19 抽至 utils/exportPdf，公开分享页复用同款导出）
        const nodes = Array.from(document.querySelectorAll('.a4-pages .a4-page')) as HTMLElement[]
        await exportResumePdf({
          nodes,
          pixelRatio,
          filename: `${title.value || 'resume'}.pdf`,
          onProgress: (done, total) => { exportProgress.value = { done, total } }
        })
        message.success('PDF 已导出')
      } catch (e: any) {
        message.error(e?.message || '导出失败')
      } finally {
        store.updateTheme({ canvasZoom: prevZoom })
        document.body.classList.remove('exporting-pdf')
        exporting.value = false
      }
    }
    const inNewMode = computed(() => !route.query.id)
    watch(() => route.query.id, async (val) => { await loadOrReset(String(val || '')) })

    // ---- 移动端适配 (2026-11-12 扩展⑦): <768 左栏抽屉 + 右栏选中弹层 ----
    // isMobile 与 CSS 断点 (768) 保持一致; drawerOpen 由「组件」按钮控制
    const isMobile = ref(false)
    const drawerOpen = ref(false)
    let mql: MediaQueryList | null = null
    const onMqlChange = (e: MediaQueryListEvent | MediaQueryList) => {
      isMobile.value = e.matches
      if (!e.matches) drawerOpen.value = false
    }
    // 移动端: 选中模块 → 右栏弹层自动展开; 取消选中 → 收起 (桌面端无影响, class 由 CSS 断点控制)
    watch(() => store.activeModuleId, (id) => {
      if (!isMobile.value) return
      // id 变化(含 null→值)时右栏弹层跟随: 选中展开, 取消收起
      rightSheetOpen.value = !!id
    })
    const rightSheetOpen = ref(false)
    const closeRightSheet = () => {
      rightSheetOpen.value = false
      store.setActiveModule(null, null)
    }

    // ---- 完整度诊断 (2026-11-12 扩展⑤): 字段权重算分 (100 分制) + 缺项清单点击直达 ----
    const completeness = computed(() => {
      const c = store.content
      const p = c.profile || {}
      const items: { key: string; label: string; score: number; max: number; target: string }[] = [
        { key: 'name', label: '姓名', score: p.name?.trim() ? 10 : 0, max: 10, target: 'profile' },
        { key: 'phone', label: '电话', score: p.phone?.trim() ? 10 : 0, max: 10, target: 'profile' },
        { key: 'email', label: '邮箱', score: p.email?.trim() ? 10 : 0, max: 10, target: 'profile' },
        { key: 'summary', label: '个人总结', score: (p.summary || '').trim() ? 10 : 0, max: 10, target: 'summary' },
        { key: 'educations', label: '教育经历', score: (c.educations || []).length ? 15 : 0, max: 15, target: 'education' },
        {
          key: 'experiences', label: '工作经历', max: 25, target: 'work',
          score: Math.min(25, (c.experiences || []).reduce((s, it) => s + ((it.company || '').trim() ? 10 : 0) + ((it.description || '').trim() ? 15 : 0), 0))
        },
        {
          key: 'projects', label: '项目经历', max: 15, target: 'project',
          score: Math.min(15, (c.projects || []).reduce((s, it) => s + ((it.name || '').trim() ? 5 : 0) + ((it.description || '').trim() ? 10 : 0), 0))
        },
        { key: 'skills', label: '专业技能', score: (c.skills || []).length ? 5 : 0, max: 5, target: 'skills' }
      ]
      const total = items.reduce((s, it) => s + it.score, 0)
      const missing = items.filter(it => it.score < it.max).map(it => ({ label: it.label, target: it.target, earned: it.score, max: it.max }))
      return { total, missing }
    })
    const completenessExpanded = ref(false)
    // 进度条百分比经 CSS 变量注入 (2026-11-12 行内样式治理: 禁 style 属性, 动态值走 setProperty)
    const completenessFillRef = ref<HTMLElement | null>(null)
    watch(() => completeness.value.total, (pct) => {
      completenessFillRef.value?.style.setProperty('--completeness-pct', String(pct))
    }, { immediate: true })
    const gotoModule = (target: string) => {
      if (target === 'profile' || target === 'summary') {
        store.setActiveModule(target, target)
      } else if (target === 'skills') {
        store.setActiveModule('skills', 'skills')
      } else {
        // 列表型模块: 有条目选第一条, 没有则新增一条 (与左栏 onAdd 同语义)
        const listMap: Record<string, { listKey: any; type: string; preset: any }> = {
          education: { listKey: 'educations', type: 'education', preset: { school: 'New School' } },
          work: { listKey: 'experiences', type: 'work', preset: { company: 'New Company' } },
          project: { listKey: 'projects', type: 'project', preset: { name: 'New Project' } }
        }
        const conf = listMap[target]
        if (!conf) return
        const list = (store.content as any)[conf.listKey] as any[]
        if (list?.length) {
          store.setActiveModule(list[0].id, conf.type)
        } else {
          const newId = store.addListItem(conf.listKey, conf.preset)
          store.setActiveModule(newId, conf.type)
        }
      }
      completenessExpanded.value = false
    }

    // ---- JSON 导入导出 + 长图 (2026-11-12 扩展⑥) ----
    const moreMenuOpen = ref(false)
    const importInputRef = ref<HTMLInputElement | null>(null)
    const downloadBlob = (blob: Blob, filename: string) => {
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    }
    // JSON 导出: { title, data(store.toObject()), exportedAt }
    const onExportJson = () => {
      moreMenuOpen.value = false
      const payload = { title: title.value, data: store.toObject(), exportedAt: new Date().toISOString() }
      downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `${title.value || 'resume'}.json`)
      message.success('JSON 已导出')
    }
    // JSON 导入: 结构校验 (content/themeConfig 必在) -> 走 create 新建; 上限 5MB
    const onImportJson = async (e: Event) => {
      moreMenuOpen.value = false
      const input = e.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      if (file.size > 5 * 1024 * 1024) {
        message.error('文件超过 5MB 上限')
        return
      }
      let parsed: any
      try {
        parsed = JSON.parse(await file.text())
      } catch {
        message.error('文件不是合法 JSON')
        return
      }
      const doc = parsed?.data || parsed
      if (!doc?.content || !doc?.themeConfig) {
        message.error('结构不完整: 缺少 content 或 themeConfig')
        return
      }
      if (saving.value) return
      saving.value = true
      try {
        const res: any = await $resumeCreate({ data: doc, img: '', title: `${parsed.title || '导入简历'}` })
        if (!res?.success) {
          message.error(res?.msg || '导入失败')
          return
        }
        const newId = res?.data?.id ? String(res.data.id) : ''
        message.success('导入成功, 已创建新简历')
        if (newId) {
          await router.replace({ query: { id: newId } })
          await loadOrReset(newId)
        }
      } catch (err: any) {
        message.error(err?.response?.data?.msg || err?.message || '导入失败')
      } finally {
        saving.value = false
      }
    }
    // 打印 / 文字版 PDF (2026-11-17 样式补全②): 复用编辑器既有 @media print——
    // 隐藏左右栏/工具栏、缩放强制 100%、逐页 break-after；浏览器「另存为 PDF」产出
    // 文字可选中/可检索的真文字层，与图片型导出 PDF（版式保真）互补。
    // 打印前清选中态，避免块高亮/悬浮控件进打印产物。
    const onPrint = () => {
      moreMenuOpen.value = false
      store.setActiveModule(null, null)
      window.print()
    }

    // 长图导出: a4-pages 各页截图纵向拼接 canvas -> 下载 png
    const exportingPng = ref(false)
    const onExportPng = async () => {
      if (exportingPng.value) return
      moreMenuOpen.value = false
      exportingPng.value = true
      const prevZoom = store.themeConfig.canvasZoom
      store.updateTheme({ canvasZoom: 1 })
      try {
        await nextTick()
        document.body.classList.add('exporting-pdf')
        const nodes = Array.from(document.querySelectorAll('.a4-pages .a4-page')) as HTMLElement[]
        if (!nodes.length) throw new Error('未找到画布页面')
        // 逐页截图, 纵向拼接到 canvas
        const canvas = document.createElement('canvas')
        const ctx2d = canvas.getContext('2d')!
        let offsetY = 0
        let scale = 2
        for (let i = 0; i < nodes.length; i++) {
          const dataUrl = await toPng(nodes[i], { cacheBust: true, pixelRatio: scale, style: { boxShadow: 'none', margin: '0' } })
          const img = new Image()
          await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('页面截图解码失败')); img.src = dataUrl })
          if (i === 0) {
            canvas.width = img.naturalWidth
            canvas.height = img.naturalHeight * nodes.length
            scale = img.naturalWidth / nodes[0].offsetWidth
          }
          ctx2d.drawImage(img, 0, offsetY)
          offsetY += img.naturalHeight
        }
        await new Promise<void>(res => canvas.toBlob(b => { if (b) downloadBlob(b, `${title.value || 'resume'}.png`); res() }, 'image/png'))
        message.success('长图已导出')
      } catch (e: any) {
        message.error(e?.message || '长图导出失败')
      } finally {
        store.updateTheme({ canvasZoom: prevZoom })
        document.body.classList.remove('exporting-pdf')
        exportingPng.value = false
      }
    }

    // 导出 Word (2026-11-17 编写打磨③): 结构化 content → .docx, 可被 Word/WPS 打开编辑。
    // 生成期间防重入; 失败提示原因不下载残缺文件 (需求 §8)。
    const exportingWord = ref(false)
    const onExportWord = async () => {
      moreMenuOpen.value = false
      if (exportingWord.value) return
      exportingWord.value = true
      try {
        const blob = await buildResumeDocx(title.value, store.content)
        downloadBlob(blob, `${title.value || 'resume'}.docx`)
        message.success('Word 已导出')
      } catch (e: any) {
        message.error(e?.message || 'Word 导出失败')
      } finally {
        exportingWord.value = false
      }
    }

    return () => (
      <div class={['resume-create-page', isMobile.value && 'is-mobile', drawerOpen.value && 'drawer-open', rightSheetOpen.value && 'sheet-open', !store.activeModuleId && 'right-collapsed']}>
        <Left />
        <div class="resume-create-page__toolbar">
          <div class="title-input">
            <Input hideDetails placeholder="请输入标题" modelValue={title.value} onUpdate:modelValue={(v: any) => (title.value = v)} />
          </div>
          {/* 完整度诊断条 (2026-11-12 扩展⑤; 2026-11-17 同排改版): 与标题同排竖直居中, 窄屏整块换行; 缺项清单下挂弹层 */}
          <div class="completeness-bar">
            <div
              class={['completeness-bar__track', completeness.value.total >= 80 && 'is-good']}
              onClick={() => (completenessExpanded.value = !completenessExpanded.value)}
            >
              <div class="completeness-bar__fill" ref={(el) => (completenessFillRef.value = el as HTMLElement)} />
              <span class="completeness-bar__label">完整度 {completeness.value.total}%</span>
            </div>
            {completenessExpanded.value && (
              <div class="completeness-bar__panel">
                {completeness.value.missing.length === 0 ? (
                  <span class="panel-done">简历信息很完整, 可以直接导出发投啦</span>
                ) : (
                  completeness.value.missing.map(m => (
                    <button key={m.target + m.label} type="button" class="panel-item" onClick={() => gotoModule(m.target)}>
                      <span class="panel-item__label">{m.label}</span>
                      <span class="panel-item__score">{`${m.earned}/${m.max}`}</span>
                      <span class="panel-item__go">去完善 →</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          {/* 自动保存状态 (2026-11-17 编写打磨④): 成功后 3s 短提示 */}
          {autoSaveHint.value && <span class="autosave-hint">{autoSaveHint.value}</span>}
          <div class="toolbar-actions">
            {inNewMode.value && (
              <div class="lang-switch" role="group" aria-label="简历语言">
                <button
                  type="button"
                  class={['lang-switch__item', lang.value === 'zh' && 'is-active']}
                  onClick={() => {
                    lang.value = 'zh'
                    if (!title.value.trim() || title.value === 'Resume') title.value = '未命名简历'
                  }}
                >中文</button>
                <button
                  type="button"
                  class={['lang-switch__item', lang.value === 'en' && 'is-active']}
                  onClick={() => {
                    lang.value = 'en'
                    if (!title.value.trim() || title.value === '未命名简历') title.value = 'Resume'
                  }}
                >EN</button>
              </div>
            )}
            {isMobile.value && (
              <Button variant="text" onClick={() => (drawerOpen.value = !drawerOpen.value)}>组件</Button>
            )}
            {!inNewMode.value && (
              <span class="share-toggle-wrap">
                <span class="share-toggle-label">公开分享</span>
                <Switch
                  checked={isPublic.value}
                  onChange={onShareToggle}
                />
                {isPublic.value && (
                  <Tooltip title="打开分享页">
                    <Button
                      variant="text"
                      onClick={() => window.open(`/resume/view/${store.resumeId}`, '_blank')}
                    >
                      查看
                    </Button>
                  </Tooltip>
                )}
              </span>
            )}
            {inNewMode.value && <Button variant="text" onClick={onNew}>新建</Button>}
            <Button variant="text" onClick={onExportPdf}>导出PDF</Button>
            {/* 撤销/重做 (2026-11-17 编写打磨②): 栈空禁用; 恢复不改 resumeId/title */}
            <Button
              variant="text"
              disabled={store.historyPast.length === 0}
              onClick={() => store.undo()}
            >撤销</Button>
            <Button
              variant="text"
              disabled={store.historyFuture.length === 0}
              onClick={() => store.redo()}
            >重做</Button>
            {/* 更多菜单 (2026-11-12 扩展⑥): JSON 导入导出 + 长图 */}
            <div class="more-menu">
              <Button variant="text" onClick={() => (moreMenuOpen.value = !moreMenuOpen.value)}>更多</Button>
              {moreMenuOpen.value && (
                <div class="more-menu__dropdown">
                  <button type="button" class="more-menu__item" onClick={onExportJson}>导出 JSON</button>
                  <button type="button" class="more-menu__item" onClick={() => importInputRef.value?.click()}>导入 JSON</button>
                  <button type="button" class="more-menu__item" onClick={onExportPng}>导出长图</button>
                  <button type="button" class="more-menu__item" disabled={exportingWord.value} onClick={onExportWord}>导出 Word</button>
                  <button type="button" class="more-menu__item" onClick={onPrint}>打印 / 文字版 PDF</button>
                </div>
              )}
            </div>
            <input
              ref={(el) => (importInputRef.value = el as HTMLInputElement)}
              type="file"
              accept="application/json,.json"
              class="json-import-input"
              onChange={onImportJson}
            />
            {!inNewMode.value && <Button color="primary" loading={saving.value} onClick={onSave}>保存</Button>}
          </div>
        </div>
        {/* AI 概要折叠条 (2026-11-20): 仅已保存简历显示, 复用分享页接口 */}
        {!inNewMode.value && (
          <div class="ai-summary-bar" data-expanded={summaryExpanded.value ? '1' : '0'}>
            <button type="button" class="ai-summary-bar__head" onClick={onToggleSummary}>
              <span class="ai-summary-bar__tag">AI 概要</span>
              <span class="ai-summary-bar__hint">
                {summaryLoading.value ? '生成中...' : summaryExpanded.value ? '收起' : '展开查看 AI 生成的简历概要'}
              </span>
              <Icon name={summaryExpanded.value ? 'arrow-up' : 'arrow-down'} />
            </button>
            {summaryExpanded.value && (
              <div class="ai-summary-bar__body">
                {summaryError.value ? (
                  <span class="ai-summary-bar__error">{summaryError.value}</span>
                ) : summaryLoading.value ? (
                  <span class="ai-summary-bar__loading"><span class="spinner" />AI 正在阅读简历并生成概要...</span>
                ) : (
                  <p class="ai-summary-bar__text">{summaryText.value}</p>
                )}
              </div>
            )}
          </div>
        )}
        <Center />
        <Right />
        {/* 移动端右栏弹层遮罩 (2026-11-12 扩展⑦): 点击遮罩 = 关闭并取消选中 */}
        {isMobile.value && rightSheetOpen.value && (
          <div class="right-sheet-mask" onClick={closeRightSheet} />
        )}
        {qualityModal.value && (
          <div class="pdf-modal">
            <div class="modal-card">
              <div class="modal-title">选择导出质量</div>
              <div class="modal-body">
                <label class="radio"><input type="radio" name="quality" checked={quality.value==='low'} onChange={() => (quality.value='low')} /> 低</label>
                <label class="radio"><input type="radio" name="quality" checked={quality.value==='normal'} onChange={() => (quality.value='normal')} /> 普通</label>
                <label class="radio"><input type="radio" name="quality" checked={quality.value==='high'} onChange={() => (quality.value='high')} /> 高</label>
              </div>
              <div class="modal-actions">
                <Button variant="text" onClick={() => (qualityModal.value=false)}>取消</Button>
                <Button color="primary" onClick={confirmExport}>确定</Button>
              </div>
            </div>
          </div>
        )}
        {exporting.value && (
          <div class="global-overlay">
            <div class="card">
              <div class="spinner" />
              <div>
                正在导出 PDF{exportProgress.value.total > 0 ? ` (第 ${exportProgress.value.done + 1} / ${exportProgress.value.total} 页)` : ' ...'}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }
})

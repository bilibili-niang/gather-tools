import { defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '网页可视化编辑器',
  description: '富文本所见即所得编辑（加粗/列表/链接/标题），可切换 HTML 源码。',
  keywords: ['富文本', '编辑器', 'wysiwyg', 'html'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const exec = (command: string, value?: string) => {
  document.execCommand(command, false, value)
}

/** 富文本编辑器（W5）：contenteditable + execCommand（原生方案，零依赖） */
export default defineComponent({
  name: 'ToolsHtmlWysiwygEditor',
  setup() {
    // ---- 编辑器状态：容器 / 富文本-源码模式 / HTML / 链接地址 ----
    const { t } = useI18n()
    const editorRef = ref<HTMLDivElement | null>(null)
    const mode = ref<'rich' | 'source'>('rich')
    const html = ref('')
    const linkUrl = ref('https://')

    // ---- 编辑交互：内容同步 / 模式切换 / 插入链接 / 生命周期 ----
    const syncFromEditor = () => {
      if (editorRef.value) html.value = editorRef.value.innerHTML
    }

    const switchMode = (next: 'rich' | 'source') => {
      if (mode.value === 'rich' && next === 'source') syncFromEditor()
      mode.value = next
    }

    const applyLink = () => {
      if (mode.value !== 'rich') return
      editorRef.value?.focus()
      exec('createLink', linkUrl.value || 'https://')
      syncFromEditor()
    }

    const onInput = () => syncFromEditor()

    onMounted(() => {
      if (editorRef.value) editorRef.value.innerHTML = html.value
    })
    // 富文本↔源码走三元条件切换，editor div 会被销毁重建；不回填的话新 div 为空，
    // 用户一输入/失焦就会用空内容覆盖源码里编辑过的 html（静默丢数据）
    watch(mode, (next) => {
      if (next !== 'rich') return
      void nextTick(() => {
        if (editorRef.value) editorRef.value.innerHTML = html.value
      })
    })
    onBeforeUnmount(syncFromEditor)

    return () => (
      <ToolPageShell title={t('tools.item.html-wysiwyg-editor.title')} description={t('tools.item.html-wysiwyg-editor.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('bold') }}>B</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('italic') }}>I</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('underline') }}>U</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('formatBlock', '<h2>') }}>H2</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('formatBlock', '<p>') }}>{t('tools.ui.wysiwygParagraph')}</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('insertUnorderedList') }}>{t('tools.ui.wysiwygBulletList')}</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('insertOrderedList') }}>{t('tools.ui.wysiwygNumberedList')}</Button>
            <Button size="small" onClick={() => { editorRef.value?.focus(); exec('formatBlock', '<blockquote>') }}>{t('tools.ui.wysiwygQuote')}</Button>
            <Input class="wysiwyg-pane__link" value={linkUrl.value}
              onChange={(e: { target: { value: string } }) => (linkUrl.value = e.target.value)} />
            <Button size="small" onClick={applyLink}>{t('tools.ui.wysiwygInsertLink')}</Button>
            <Tag>{t('tools.ui.wysiwygExecNote')}</Tag>
          </div>
          <div class="tool-plain__divider" />
          {mode.value === 'rich' ? (
            <div
              ref={editorRef}
              class="wysiwyg-pane__editor md-pane__preview"
              contenteditable
              onInput={onInput}
              onBlur={syncFromEditor}
            />
          ) : (
            <Input type="textarea"
              value={html.value}
              autoSize={{ minRows: 12, maxRows: 24 }}
              onChange={(e: { target: { value: string } }) => (html.value = e.target.value)}
            />
          )}
          <div class="transform-pane__actions">
            <Button onClick={() => switchMode(mode.value === 'rich' ? 'source' : 'rich')}>
              {mode.value === 'rich' ? t('tools.ui.wysiwygViewHtml') : t('tools.ui.wysiwygViewRich')}
            </Button>
            <Button type="primary" onClick={() => copyText(html.value, t('tools.ui.copiedHtml'))}>{t('tools.ui.wysiwygCopyHtml')}</Button>
            <Button onClick={() => { html.value = ''; if (editorRef.value) editorRef.value.innerHTML = '' }}>{t('tools.ui.emailClear')}</Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

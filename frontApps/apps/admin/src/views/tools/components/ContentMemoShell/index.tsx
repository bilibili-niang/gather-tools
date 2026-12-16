import { defineComponent, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { message } from '@pkg/ui'
import { writeClipboard } from '@pkg/utils'
import './index.scss'

/**
 * E 类内容页统一模板（FR-A9）：结构化数据驱动（非散落 JSX），
 * 左侧分类锚点 + 右侧条目列表；代码条目点击一键复制。
 */
export interface MemoItem {
  /** 条目名（如命令、快捷键） */
  term: string
  /** 说明 */
  desc: string
  /** 可复制内容（缺省用 term） */
  code?: string
}

export interface MemoSection {
  id: string
  title: string
  items: MemoItem[]
}

export default defineComponent({
  name: 'ToolsContentMemoShell',
  props: {
    sections: { type: Array as PropType<MemoSection[]>, required: true },
    note: { type: String, default: '' }
  },
  setup(props) {
    const { t } = useI18n()
    const copyCode = async (item: MemoItem) => {
      const ok = await writeClipboard(item.code ?? item.term)
      if (ok) message.success(t('tools.ui.copied'))
      else message.warning(t('tools.ui.copyFailed'))
    }

    return () => (
      <div class="memo-shell">
        <nav class="memo-shell__nav">
          {props.sections.map((section) => (
            <a key={section.id} class="memo-shell__nav-item" href={`#${section.id}`}>
              {section.title}
            </a>
          ))}
        </nav>
        <div class="memo-shell__body">
          {props.note ? <p class="memo-shell__note">{props.note}</p> : null}
          {props.sections.map((section) => (
            <section key={section.id} id={section.id} class="memo-shell__section">
              <h2 class="memo-shell__section-title">{section.title}</h2>
              <div class="memo-shell__items">
                {section.items.map((item) => (
                  <button key={item.term} class="memo-shell__item" onClick={() => copyCode(item)}>
                    <code class="memo-shell__term">{item.term}</code>
                    <span class="memo-shell__desc">{item.desc}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    )
  }
})

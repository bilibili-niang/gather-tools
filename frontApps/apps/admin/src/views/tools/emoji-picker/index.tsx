import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { EMOJI_GROUPS, emojiCodePoints, type EmojiEntry } from '../utils/emojiDict'

export const routeMeta: RouteMeta = {
  title: '表情符号选择器',
  description: 'Emoji 搜索与分类浏览，点击复制，展示名称与码点。',
  keywords: ['emoji', '表情', '符号', '复制'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Emoji 选择器（W3）：搜索过滤 + 分类网格 + 码点/代理对展示，字典见 utils/emojiDict.ts */
export default defineComponent({
  name: 'ToolsEmojiPicker',
  setup() {
    // ---- 状态：搜索词 / 当前分组 / 选中项 ----
    const { t } = useI18n()
    const query = ref('')
    const activeGroup = ref('')
    const selected = ref<EmojiEntry | null>(null)

    // ---- 派生：分组 / 过滤结果 / 码点详情 ----
    const groups = computed(() => [
      { key: '', label: '' },
      ...EMOJI_GROUPS.map((g) => ({ key: g.group, label: t(g.group) }))
    ])

    const filtered = computed(() => {
      const q = query.value.trim().toLowerCase()
      return EMOJI_GROUPS.filter((g) => !activeGroup.value || g.group === activeGroup.value)
        .map((g) => ({
          group: t(g.group),
          items: g.items.filter((item) => {
            if (!q) return true
            if (item.name.toLowerCase().includes(q) || item.emoji === q) return true
            // 关键词存 i18n key，按当前语言翻译后匹配（英文/日文用户也能搜到）
            return item.keywordsKeys.some((key) => t(key).toLowerCase().includes(q))
          })
        }))
        .filter((g) => g.items.length > 0)
    })

    const detail = computed(() => (selected.value ? emojiCodePoints(selected.value.emoji) : null))

    return () => (
      <ToolPageShell title={t('tools.item.emoji-picker.title')} description={t('tools.item.emoji-picker.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Input
              value={query.value}
              placeholder={t('tools.ui.emojiSearchPlaceholder')}
              onChange={(e: { target: { value: string } }) => (query.value = e.target.value)}
            />
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            {groups.value.map((group) => (
              <Tag
                key={group.key}
                color={activeGroup.value === group.key ? 'blue' : undefined}
                class="emoji-pane__tag"
                onClick={() => (activeGroup.value = group.key)}
              >
                {group.label || t('tools.ui.emojiAll')}
              </Tag>
            ))}
          </div>
          <div class="tool-plain__divider" />
          {selected.value && detail.value ? (
            <div class="emoji-pane__detail">
              <button class="emoji-pane__big" onClick={() => copyText(selected.value?.emoji ?? '', t('tools.ui.copiedEmoji'))}>
                {selected.value.emoji}
              </button>
              <div class="unit-pane__grid">
                <div class="unit-pane__row-static">
                  <span class="unit-pane__row-name">{t('tools.ui.emojiName')}</span>
                  <span class="unit-pane__row-value">{selected.value.name}</span>
                </div>
                <button
                  class="unit-pane__row"
                  onClick={() => copyText(detail.value?.codePoints ?? '', t('tools.ui.copiedCodePoints'))}
                >
                  <span class="unit-pane__row-name">{t('tools.ui.emojiCodePoints')}</span>
                  <span class="unit-pane__row-value">{detail.value.codePoints}</span>
                </button>
                <button
                  class="unit-pane__row"
                  onClick={() => copyText(detail.value?.surrogate ?? '', t('tools.ui.copiedSurrogate'))}
                >
                  <span class="unit-pane__row-name">{t('tools.ui.emojiSurrogate')}</span>
                  <span class="unit-pane__row-value">{detail.value.surrogate}</span>
                </button>
              </div>
            </div>
          ) : null}
          <div class="tool-plain__divider" />
          {filtered.value.length ? (
            filtered.value.map((group) => (
              <div key={group.group} class="emoji-pane__group">
                <span class="tool-plain__label">{group.group}</span>
                <div class="emoji-pane__grid">
                  {group.items.map((item) => (
                    <button
                      key={item.emoji + item.name}
                      class={`emoji-pane__item ${selected.value?.emoji === item.emoji ? 'emoji-pane__item--active' : ''}`}
                      title={item.name}
                      onClick={() => {
                        selected.value = item
                        copyText(item.emoji, t('tools.ui.copiedUnit', { name: item.emoji }))
                      }}
                    >
                      {item.emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))
          ) : (
            <p class="tool-plain__label">{t('tools.ui.emojiNoMatch')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})

/**
 * TagEditModal - 分享资源「编辑标签」弹窗（自 ShareResourceActions/index.tsx 原样迁出）
 *
 * - 弹窗 JSX + 按类型分组勾选表单 + 爬虫锁定规则判断 + 覆盖式保存调用随迁
 * - 保存成功后 emit('saved')，由父级（ShareResourceActions）回调宿主刷新
 * - open() 时序与迁出前一致：回填当前勾选 → 拉取标签类型 → 加载完成后再显示弹窗
 * - 样式沿用页面级 index.scss 的 share-resource-actions__tag-* 类名（父组件已引入），不新建 scss
 */
import { computed, defineComponent, ref, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { Modal } from '@pkg/ui'
import {
  getShareTagTypes,
  setShareTags,
  type ShareItem,
  type ShareTagItem,
  type ShareTagTypeItem
} from '@/api/share'

export default defineComponent({
  name: 'TagEditModal',
  props: {
    record: { type: Object as PropType<ShareItem>, required: true }
  },
  emits: ['saved'],
  setup(props, { emit, expose }) {
    const { t } = useI18n()
    const visible = ref(false)
    const savingTags = ref(false)
    const tagTypes = ref<ShareTagTypeItem[]>([])
    const selectedTagIds = ref<string[]>([])
    // 爬取来源的「网盘资源」是默认类型，前端禁止取消（后端 setShareTags 亦有守卫）
    const isCrawlSource = computed(() => props.record.sourceType === 'crawl')
    const isTagLocked = (tag: ShareTagItem) => isCrawlSource.value && tag.name === '网盘资源'

    /** 打开弹窗（父级经 ref 调用）：先回填并拉取类型，加载完成后再显示（保持迁出前时序） */
    const open = async () => {
      selectedTagIds.value = (props.record.tags ?? []).map(t => t.id)
      // 失败 toast 已由 api 层统一提示，标签类型为空时弹窗内无组可勾选
      const res = await getShareTagTypes()
      if (res?.isSuccess()) tagTypes.value = res.getData() ?? []
      visible.value = true
    }

    const toggleTag = (tag: ShareTagItem) => {
      if (isTagLocked(tag)) return
      const index = selectedTagIds.value.indexOf(tag.id)
      if (index > -1) selectedTagIds.value.splice(index, 1)
      else selectedTagIds.value.push(tag.id)
    }

    const saveTags = async () => {
      savingTags.value = true
      try {
        const res = await setShareTags(props.record.id, selectedTagIds.value)
        // 成败提示均已由 api 层统一提示（「标签已保存」/「保存资源标签失败」）；
        // 失败弹窗留存可重试，成功才关闭并通知宿主刷新
        if (res?.isSuccess()) {
          visible.value = false
          emit('saved')
        }
      } finally {
        savingTags.value = false
      }
    }

    expose({ open })

    return () => (
      <Modal
        open={visible.value}
        title={t('shareAdmin.tagModal.title')}
        width={560}
        okText={t('shareAdmin.tagModal.save')}
        cancelText={t('core.confirm.cancel')}
        confirmLoading={savingTags.value}
        onOk={saveTags}
        onCancel={() => (visible.value = false)}
      >
        <div class="share-resource-actions__tag-groups">
          {isCrawlSource.value && (
            <p class="share-resource-actions__tag-lock-hint">
              {t('shareAdmin.tagModal.lockHint', { tag: '网盘资源' })}
            </p>
          )}
          {tagTypes.value.map(type => (
            <div key={type.id} class="share-resource-actions__tag-group">
              <div class="share-resource-actions__tag-group-name">{type.name}</div>
              <div class="share-resource-actions__tag-options">
                {type.tags.map(tag => {
                  const locked = isTagLocked(tag)
                  return (
                    <button
                      type="button"
                      key={tag.id}
                      class={[
                        'share-resource-actions__tag-option',
                        {
                          'share-resource-actions__tag-option--active': locked || selectedTagIds.value.includes(tag.id),
                          'share-resource-actions__tag-option--locked': locked
                        }
                      ]}
                      disabled={locked}
                      title={locked ? t('shareAdmin.tagModal.lockTitle') : undefined}
                      onClick={() => toggleTag(tag)}
                    >
                      {tag.name}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </Modal>
    )
  }
})

import './index.scss'
import { defineComponent, computed } from 'vue'
import { Icon } from '@pkg/ui'
import { formatDate } from '@pkg/core'
import { useRouter } from 'vue-router'

export default defineComponent({
  name: 'ResumeCard',
  props: {
    empty: { type: Boolean, default: false },
    data: {
      type: Object,
      default: () => ({ title: '未命名简历', id: 0, createdAt: '' })
    }
  },
  setup(props) {
    const router = useRouter()

    // 解析简历内容 (契约: 后端 data 字段 = store.toObject() 产出的 { content, themeConfig })
    const resumeContent = computed(() => {
      const raw = props.data?.data
      if (!raw) return null
      try {
        const obj = typeof raw === 'string' ? JSON.parse(raw) : raw
        return obj?.content || null
      } catch (e) {
        // 存量脏数据按契约视为无效, 卡片按无内容渲染 (2026-11-12 移除旧 blocks 兼容分支)
        console.error('ResumeCard parse error:', e)
        return null
      }
    })

    // 提取关键展示信息
    const displayInfo = computed(() => {
      const c = resumeContent.value
      if (!c) return []

      const list = []
      // 基础信息
      if (c.profile?.name) list.push(c.profile.name)
      if (c.profile?.title) list.push(c.profile.title)
      if (c.profile?.phone) list.push(c.profile.phone)
      if (c.profile?.email) list.push(c.profile.email)

      // 教育经历 (取第一条)
      if (c.educations?.length > 0) {
        const edu = c.educations[0]
        if (edu.school) list.push(edu.school)
        if (edu.major) list.push(edu.major)
      }

      // 工作经历 (取第一条)
      if (c.experiences?.length > 0) {
        const exp = c.experiences[0]
        if (exp.company) list.push(exp.company)
        if (exp.position) list.push(exp.position)
      }

      return list.filter(Boolean)
    })

    // 获取每行的内容片段 (避免每行内容完全一样)
    const getRowContent = (rowIndex: number, allInfo: string[]) => {
      if (allInfo.length === 0) return []
      const offset = rowIndex % allInfo.length
      return [...allInfo.slice(offset), ...allInfo.slice(0, offset)]
    }

    return () => {
      if (props.empty) {
        return (
          <div
            class="resume-card resume-card-empty p-1"
            onClick={() => router.push('/resume/create')}
          >
            <div class="empty-icon flex align-center justify-center h-full">
              <div class="icon-wrapper">
                <Icon name="add" size={32} />
              </div>
              <span class="empty-text">新建简历</span>
            </div>
          </div>
        )
      }
      return (
        <div class="resume-card p-0" onClick={() => router.push(`/resume/create?id=${props.data?.id}`)}>
          {/* 缩略图区域: img 有值显示真实截图, 否则渐变占位 (2026-11-12 交互优化③) */}
          <div class="preview-area">
            {props.data?.img ? (
              <img class="preview-thumb" src={props.data.img} alt="" />
            ) : (
              <div class="preview-placeholder"></div>
            )}

            {/* 滚动文字信息 - 横向滚动 (字号/时长按行固定于 scss, 不再随机, 2026-11-12 视觉稳定) */}
            {displayInfo.value.length > 0 && (
              <div class="scrolling-info-mask">
                <div class="scrolling-content">
                  {[0, 1, 2, 3, 4].map((rowIndex) => {
                    const rowItems = getRowContent(rowIndex, displayInfo.value)
                    return (
                      <div class={`scroll-row scroll-row-${rowIndex + 1}`} key={rowIndex}>
                        {[0, 1, 2].map((dup) => (
                          <div class="scroll-group" key={dup}>
                            {(rowIndex % 2 === 0 ? rowItems : [...rowItems].reverse()).map((text, i) => (
                              <span class="scroll-item" key={`${rowIndex}-${dup}-${i}`}>{text}</span>
                            ))}
                          </div>
                        ))}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <div class="info-area">
            <div class="title text-truncate">{props.data?.title || '未命名简历'}</div>
            <div class="bottom-info-time">
              {formatDate(props.data?.createdAt || '')}
            </div>
          </div>

          {/* 悬浮操作提示 (2026-11-12 UX: hover 明示可继续编辑) */}
          <div class="hover-actions">继续编辑</div>
        </div>
      )
    }
  }
})

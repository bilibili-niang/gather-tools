import { defineComponent, type PropType } from 'vue'
import { ICON_BADGE, ICON_SYMBOL, iconForFile, iconForKind, type IconKind } from '@/utils/fileIcon'
import './FileIcon.scss'

/**
 * 文件类型 icon（纯展示）：tab 栏与首页 MRU 列表共用。
 * 两种形态：
 * - badge：类型色圆角矩形 + 字母标（md/csv/xls/doc/pdf）
 * - symbol：单色路径图标（文本/代码/图片/媒体/模型/思维导图/二进制）
 * 颜色集中在 FileIcon.scss 的 fi-* 类上，svg 一律 currentColor，不写行内样式。
 */
export default defineComponent({
  name: 'FileIcon',
  props: {
    /** 运行时 ViewerKind（tab 场景，含 binary 修正，优先于 file） */
    kind: { type: String as PropType<Parameters<typeof iconForKind>[0]>, required: false },
    /** 文件名（首页列表场景，静态路由推断） */
    file: { type: String, required: false },
  },
  setup(props) {
    return () => {
      const icon: IconKind = props.kind ? iconForKind(props.kind) : iconForFile(props.file ?? '')
      const badge = ICON_BADGE[icon]
      const isSymbol = !!ICON_SYMBOL[icon]
      return (
        <svg
          class={{ 'file-icon': true, [`fi-${icon}`]: true, symbol: isSymbol }}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          {badge ? (
            <>
              <rect class="fi-bg" x="2" y="2" width="20" height="20" rx="5" />
              <text
                class="fi-label"
                x="12"
                y={badge.length > 1 ? '15.6' : '17'}
                text-anchor="middle"
                font-size={badge.length > 1 ? 6.5 : 12}
              >
                {badge}
              </text>
            </>
          ) : icon === 'text' ? (
            <>
              <path class="fi-stroke" d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z" />
              <path class="fi-stroke" d="M14 3v4.5h4.5" />
              <path class="fi-stroke thin" d="M8.5 12.5h7M8.5 16h4.5" />
            </>
          ) : icon === 'code' ? (
            <>
              <path class="fi-stroke" d="M14 3H7a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 7 21h10a1.5 1.5 0 0 0 1.5-1.5V7.5z" />
              <path class="fi-stroke" d="M14 3v4.5h4.5" />
              <path class="fi-stroke thin" d="M10 12l-2 2.5 2 2.5M14 12l2 2.5-2 2.5" />
            </>
          ) : icon === 'xmind' ? (
            <>
              <circle class="fi-fill" cx="6" cy="12" r="2.4" />
              <circle class="fi-fill" cx="17.5" cy="6" r="2.4" />
              <circle class="fi-fill" cx="17.5" cy="18" r="2.4" />
              <path class="fi-stroke thin" d="M8.2 11l7-3.8M8.2 13l7 3.8" />
            </>
          ) : icon === 'image' ? (
            <>
              <rect class="fi-stroke" x="3" y="4.5" width="18" height="15" rx="2.5" />
              <circle class="fi-fill" cx="8.5" cy="9.5" r="1.8" />
              <path class="fi-stroke thin" d="M4.5 17.5l4.5-4.5 3.5 3.5 3-3 4 4" />
            </>
          ) : icon === 'media' ? (
            <>
              <circle class="fi-stroke" cx="12" cy="12" r="8.5" />
              <path class="fi-fill" d="M10 8.5l6 3.5-6 3.5z" />
            </>
          ) : icon === 'model' ? (
            <>
              <path class="fi-stroke" d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" />
              <path class="fi-stroke thin" d="M12 12l8-4.5M12 12L4 7.5M12 12v9" />
            </>
          ) : (
            // binary：hex 兜底家族
            <>
              <rect class="fi-stroke" x="3.5" y="4.5" width="17" height="15" rx="2.5" />
              <path class="fi-stroke thin" d="M7 9v-2M7 11v2M7 15v2M17 9v-2M17 11v2M17 15v2" />
              <circle class="fi-fill" cx="12" cy="12" r="1.8" />
            </>
          )}
        </svg>
      )
    }
  },
})

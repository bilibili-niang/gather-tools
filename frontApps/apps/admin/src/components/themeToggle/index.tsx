/**
 * 主题切换开关
 * 封装 @pkg/ui 的 ThemeSwitch,绑定 admin 项目事实标准 applyTheme
 * 用于用户下拉菜单 info 行右侧,深色/浅色一键切换
 * compact 档：渲染 antd small 小开关（landing 头部等窄空间场景）
 */
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { message, Switch, ThemeSwitch } from '@pkg/ui'
import { applyTheme } from '@/composables/theme'
import './style.scss'

export default defineComponent({
  name: 'ThemeToggle',
  props: {
    /** 紧凑档：antd small 小开关（默认 false = 月亮胶囊 ThemeSwitch） */
    compact: { type: Boolean, default: false }
  },
  setup(props) {
    const { t } = useI18n()
    /**
     * 初始从 DOM 读取,确保下拉菜单首次打开时开关状态与实际主题一致
     */
    const isDark = ref<boolean>(document.documentElement.getAttribute('theme') === 'dark')

    /**
     * 同步外部主题变更(由 setThemeMode / applyTheme 派发的 theme-change 事件)
     */
    const syncFromDom = (): void => {
      isDark.value = document.documentElement.getAttribute('theme') === 'dark'
    }

    onMounted(() => window.addEventListener('theme-change', syncFromDom))
    onBeforeUnmount(() => window.removeEventListener('theme-change', syncFromDom))

    /**
     * 点击开关触发主题切换
     * applyTheme 会写 DOM attribute、localStorage 并派发 theme-change
     */
    // antd Switch onChange 契约是 CheckedType（string | number | boolean），运行时恒传 boolean，宽参签名兼容
    const onChange = (checked: string | number | boolean): void => {
      const mode: 'dark' | 'light' = checked ? 'dark' : 'light'
      applyTheme(mode)
      message.success(mode === 'dark' ? t('common.themeToggle.toastDark') : t('common.themeToggle.toastLight'))
    }

    return () => props.compact ? (
      <div class="theme-toggle theme-toggle--compact" title={isDark.value ? t('common.themeToggle.switchToLight') : t('common.themeToggle.switchToDark')}>
        <Switch
          size="small"
          checked={isDark.value}
          onChange={onChange}
        />
      </div>
    ) : (
      <div class="theme-toggle" title={isDark.value ? t('common.themeToggle.switchToLight') : t('common.themeToggle.switchToDark')}>
        <ThemeSwitch
          size="small"
          checked={isDark.value}
          onChange={onChange}
        />
      </div>
    )
  }
})

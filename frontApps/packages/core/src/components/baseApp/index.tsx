import { appLocale } from '../../locale'
import { ConfigProvider, Empty, EmptyImage, antdLocaleZhCN as zhCN, antdLocaleEnUS as enUS, antdLocaleJaJP as jaJP } from '@pkg/ui'
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { PREFIX_CLS } from '@pkg/config'
import { theme as antdTheme } from '@pkg/ui'

// antd 组件内置空态（Table/Select/List 等）经 ConfigProvider renderEmpty 输出，
// 这里统一接管为项目小黑插画；Table/Select 一类用紧凑尺寸（对齐 antd SIMPLE 惯例）
const SIMPLE_EMPTY_COMPONENTS = new Set([
  'Table',
  'List',
  'Select',
  'TreeSelect',
  'Cascader',
  'Transfer',
  'Mentions'
])

const renderEmptyHandler = (componentName?: string) => (
  <Empty image={<EmptyImage small={SIMPLE_EMPTY_COMPONENTS.has(componentName || '')} />} />
)

export default defineComponent({
  name: 'BaseApp',
  setup(props, { slots }) {
    const themeVersion = ref(0)
    const onThemeChange = () => {
      themeVersion.value++
    }
    onMounted(() => window.addEventListener('theme-change', onThemeChange))
    onBeforeUnmount(() => window.removeEventListener('theme-change', onThemeChange))

    return () => {
      // 建立响应依赖，主题变化时重新计算
      void themeVersion.value
      const isDark = document.documentElement.getAttribute('theme') === 'dark'
      const themeConfig = {
        inherit: true,
        algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {}
      } as any
      // antd 组件内置文案随语言响应式切换(需求 .docs/11-25/admin多语言需求.md D6):
      // 宿主 useLocale 写 appLocale,这里读值建立响应依赖
      const antdLocale = { zh_CN: zhCN, en_US: enUS, ja_JP: jaJP }[appLocale.value]
      return (
        <ConfigProvider prefixCls={PREFIX_CLS} locale={antdLocale} theme={themeConfig} renderEmpty={renderEmptyHandler}>
          <div class={`${PREFIX_CLS}-base-app`}>{slots.default?.()}</div>
          <Progress/>
        </ConfigProvider>
      )
    }
  }
})

const progress = ref(1)

export const AppProgress = {
  start: () => {
    progress.value = 0
  },
  done: () => {
    progress.value = 1
  }
}

const Progress = defineComponent({
  setup() {
    return () => {
      return (
        <div class={['base-app-progress', progress.value >= 1 && 'base-app-progress--done']}>
          <div class="base-app-progress__bar"></div>
        </div>
      )
    }
  }
})

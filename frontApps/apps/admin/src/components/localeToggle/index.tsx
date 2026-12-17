/**
 * 语言切换器(需求 .docs/11-25/admin多语言需求.md)
 *
 * 顶栏 B 端 + LandingHeader C 端共用;语言原生名(简体中文/English/日本語)不随界面翻译。
 * 控件用 @pkg/ui Select 小号档:3 选项、键盘可达、随 antd locale 联动。
 */
import { defineComponent } from 'vue'
import { Select } from '@pkg/ui'
import { useLocale } from '@/composables/useLocale'
import type { AppLocale } from '@/locales'
import './index.scss'

/**
 * label 用 VNode 承载「全称 + 短标签」两层：宽屏显示全称（简体中文），
 * 窄屏（≤768px）CSS 切到短标签（中/EN/日），给顶栏的 GitHub 图标 / 品牌名让位。
 * 原生名不随界面语言翻译——短标签同理（中/EN/日 是语言代码缩写，非翻译）。
 * antd Select 的 options.label 类型为 any，支持 VNode（fork 源码 components/select/index.tsx 确认）。
 */
const LOCALE_OPTIONS: { value: AppLocale; label: any }[] = [
  {
    value: 'zh-CN',
    label: <><span class="locale-toggle__label-full">简体中文</span><span class="locale-toggle__label-short">中</span></>,
  },
  {
    value: 'en-US',
    label: <><span class="locale-toggle__label-full">English</span><span class="locale-toggle__label-short">EN</span></>,
  },
  {
    value: 'ja-JP',
    label: <><span class="locale-toggle__label-full">日本語</span><span class="locale-toggle__label-short">日</span></>,
  },
]

export default defineComponent({
  name: 'LocaleToggle',
  setup() {
    const { locale, setLocale } = useLocale()
    return () => (
      <div class="locale-toggle" title={
        locale.value === 'zh-CN' ? '切换语言' : locale.value === 'en-US' ? 'Switch language' : '言語切替'
      }>
        <Select
          class="locale-toggle__select"
          // 下拉面板私有 class：面板与触发器同宽（样式见 index.scss 的 .locale-toggle__dropdown）
          popupClassName="locale-toggle__dropdown"
          size="small"
          value={locale.value}
          options={LOCALE_OPTIONS}
          onChange={(v: string) => void setLocale(v as AppLocale)}
        />
      </div>
    )
  },
})

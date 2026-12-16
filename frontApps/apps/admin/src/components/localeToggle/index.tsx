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

const LOCALE_OPTIONS: { value: AppLocale; label: string }[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語' },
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

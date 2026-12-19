import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { obfuscateWithZeroWidth, stripZeroWidth } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '文字混淆工具',
  description: '零宽字符插入混淆文本，肉眼无差异但可防简单比对抓取，附清除功能。',
  keywords: ['混淆', '零宽字符', '反爬', '隐形字符'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Mode = 'obfuscate' | 'strip'

/** 零宽字符混淆（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsStringObfuscator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：混淆/还原模式 + 文本 + 插入间隔 ----
    const mode = ref<Mode>('obfuscate')
    const input = ref('')
    const everyNth = ref(1)

    // ---- 派生计算：混淆/还原结果 + 零宽字符检测 ----
    const output = computed(() => {
      if (!input.value) return ''
      if (mode.value === 'strip') return stripZeroWidth(input.value)
      return obfuscateWithZeroWidth(input.value, everyNth.value)
    })

    /** 是否含零宽字符（原实现返回中文字符串且 cast 成 string，改为 boolean 由渲染层按语言选文案） */
    const hasZeroWidth = computed(() =>
      !!input.value && stripZeroWidth(input.value).length !== input.value.length
    )

    return () => (
      <ToolPageShell title={t('tools.item.string-obfuscator.title')} description={t('tools.item.string-obfuscator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={mode.value}
              onChange={(e: { target: { value: Mode } }) => (mode.value = e.target.value)}
            >
              <Radio.Button value="obfuscate">{t('tools.ui.obfuscate')}</Radio.Button>
              <Radio.Button value="strip">{t('tools.ui.stripZeroWidth')}</Radio.Button>
            </Radio.Group>
            {mode.value === 'obfuscate' ? (
              <div class="tool-plain__field">
                <span class="tool-plain__label">{t('tools.ui.obfuscateEvery')}</span>
                <InputNumber
                  value={everyNth.value}
                  min={1}
                  max={20}
                  precision={0}
                  onChange={(v: number | string | null) =>
                    (everyNth.value = Math.min(20, Math.max(1, Math.floor(Number(v) || 1))))
                  }
                />
              </div>
            ) : null}
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">
            {t('tools.ui.inputLabel')}
            {mode.value === 'strip' ? `（${hasZeroWidth.value ? t('tools.ui.zeroWidthYes') : t('tools.ui.zeroWidthNo')}）` : ''}
          </span>
          <Input type="textarea"
            value={input.value}
            autoSize={{ minRows: 4, maxRows: 10 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.outputLabel')}</span>
          <div class="tool-plain__result-row">
            <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 4, maxRows: 10 }} />
            <Button type="primary" disabled={!output.value} onClick={() => copyText(output.value, t('tools.ui.copiedResult'))}>
              {t('tools.ui.copyShort')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '唯一标识生成器',
  description: '批量生成 UUID v4（随机）与 NIL 标识，本地 crypto 生成，不联网。',
  keywords: ['uuid', 'guid', '唯一标识', 'v4'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

/** crypto.getRandomValues 实现 RFC 4122 v4（无需依赖，本地生成） */
function uuidV4(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

type UuidVersion = 'v4' | 'nil'

/**
 * 唯一标识生成器（W1 验证工具）：v4 批量 + NIL。
 * v1/v3/v5 依赖时钟/MD5 实现，随 W2 波次补全（注册表已登记）。
 */
export default defineComponent({
  name: 'ToolsUuidGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：UUID 版本/生成数量/时间种子 ----
    const version = ref<UuidVersion>('v4')
    const count = ref(5)
    /** 刷新种子：自增强制 computed 重算（v4 每次随机） */
    const seed = ref(0)

    // ---- 派生计算：按版本/数量/种子生成 UUID 列表 + 拼接文本 ----
    const items = computed<string[]>(() => {
      void seed.value
      if (version.value === 'nil') return [NIL_UUID]
      return Array.from({ length: count.value }, () => uuidV4())
    })
    const joined = computed(() => items.value.join('\n'))

    return () => (
      <ToolPageShell
        title={t('tools.item.uuid-generator.title')}
        description={t('tools.item.uuid-generator.desc')}
      >
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={version.value}
              onChange={(e: { target: { value: UuidVersion } }) => (version.value = e.target.value)}
            >
              <Radio.Button value="v4">UUID v4</Radio.Button>
              <Radio.Button value="nil">NIL</Radio.Button>
            </Radio.Group>
            <InputNumber
              value={count.value}
              min={1}
              max={100}
              precision={0}
              disabled={version.value === 'nil'}
              onChange={(v: number | string | null) =>
                (count.value = Math.min(100, Math.max(1, Math.floor(Number(v) || 1))))
              }
            />
            <Button disabled={version.value === 'nil'} onClick={() => (seed.value += 1)}>
              {t('tools.ui.refresh')}
            </Button>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__result">
            <span class="tool-plain__label">{t('tools.ui.tokenResults', { count: items.value.length })}</span>
            <div class="tool-plain__result-row">
              <Input type="textarea"
                value={joined.value}
                readonly
                autoSize={{ minRows: Math.min(8, items.value.length) }}
              />
              <Button type="primary" onClick={() => copyText(joined.value, t('tools.ui.copiedAllIds'))}>
                {t('tools.ui.copyAll')}
              </Button>
            </div>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

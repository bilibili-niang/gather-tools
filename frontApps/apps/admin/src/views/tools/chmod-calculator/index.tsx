import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '文件权限计算器',
  description: '勾选 rwx 权限，生成 chmod 数字（如 755）与命令行。',
  keywords: ['chmod', '权限', 'linux', 'rwx', '777'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Bit = 'read' | 'write' | 'exec'

const WHO: { key: 'owner' | 'group' | 'other'; labelKey: string }[] = [
  { key: 'owner', labelKey: 'tools.ui.chmodOwner' },
  { key: 'group', labelKey: 'tools.ui.chmodGroup' },
  { key: 'other', labelKey: 'tools.ui.chmodOther' }
]

const BITS: { key: Bit; value: number; letter: string }[] = [
  { key: 'read', value: 4, letter: 'r' },
  { key: 'write', value: 2, letter: 'w' },
  { key: 'exec', value: 1, letter: 'x' }
]

/** 3×3 rwx 勾选 → chmod 八进制 + 命令 + 符号模式（W2） */
export default defineComponent({
  name: 'ToolsChmodCalculator',
  setup() {
    // ---- 输入状态：三类权限位（属主/组/其他）+ 路径 ----
    const { t } = useI18n()
    const perms = ref<Record<'owner' | 'group' | 'other', Record<Bit, boolean>>>({
      owner: { read: true, write: true, exec: false },
      group: { read: true, write: false, exec: false },
      other: { read: true, write: false, exec: false }
    })
    const path = ref('/path/to/file')

    // ---- 派生计算：八进制 / 符号表示 / chmod 命令 ----
    const octal = computed(() =>
      WHO.map(({ key }) =>
        BITS.reduce((sum, bit) => (perms.value[key][bit.key] ? sum + bit.value : sum), 0)
      ).join('')
    )

    const symbolic = computed(() =>
      WHO.map(({ key }) =>
        BITS.map((bit) => (perms.value[key][bit.key] ? bit.letter : '-')).join('')
      ).join('')
    )

    const command = computed(() => `chmod ${octal.value} ${path.value.trim() || '<path>'}`)

    const toggle = (who: 'owner' | 'group' | 'other', bit: Bit, checked: boolean) => {
      perms.value = { ...perms.value, [who]: { ...perms.value[who], [bit]: checked } }
    }

    return () => (
      <ToolPageShell title={t('tools.item.chmod-calculator.title')} description={t('tools.item.chmod-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="chmod-pane__grid">
            {WHO.map((who) => (
              <div key={who.key} class="chmod-pane__who">
                <span class="tool-plain__label">{t(who.labelKey)}</span>
                <div class="tool-plain__controls">
                  {BITS.map((bit) => (
                    <Checkbox
                      key={bit.key}
                      checked={perms.value[who.key][bit.key]}
                      onChange={(e: { target: { checked: boolean } }) => toggle(who.key, bit.key, e.target.checked)}
                    >
                      {bit.letter}（{bit.value}）
                    </Checkbox>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div class="tool-plain__divider" />
          <div class="unit-pane__grid">
            <button class="unit-pane__row" onClick={() => copyText(octal.value, t('tools.ui.copiedPermission'))}>
              <span class="unit-pane__row-name">{t('tools.ui.chmodPermissionNumber')}</span>
              <span class="unit-pane__row-value">{octal.value}</span>
            </button>
            <button class="unit-pane__row" onClick={() => copyText(symbolic.value, t('tools.ui.copiedSymbolic'))}>
              <span class="unit-pane__row-name">{t('tools.ui.chmodSymbolic')}</span>
              <span class="unit-pane__row-value">{symbolic.value}</span>
            </button>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.chmodTargetPath')}</span>
          <Input
            value={path.value}
            placeholder="/path/to/file"
            onChange={(e: { target: { value: string } }) => (path.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__result">
            <span class="tool-plain__label">{t('tools.ui.chmodCommand')}</span>
            <div class="tool-plain__result-row">
              <Input value={command.value} readonly onChange={() => {}} />
              <Button type="primary" onClick={() => copyText(command.value, t('tools.ui.copiedCommand'))}>
                {t('tools.ui.chmodCopyCommand')}
              </Button>
            </div>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})

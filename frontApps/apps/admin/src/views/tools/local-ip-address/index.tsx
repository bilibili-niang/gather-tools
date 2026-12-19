import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '本地 IP 地址',
  description: '通过 WebRTC 枚举本机 IPv4/IPv6 地址（现代浏览器可能仅给出 mDNS 别名）。',
  keywords: ['ip', '本机', '内网', 'webrtc'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface CandidateInfo {
  address: string
  kind: string
  family: 'IPv4' | 'IPv6'
}

/** 本地 IP（W5 C 类）：WebRTC ICE candidate 枚举；Chrome 未授权时给 .local mDNS 名 */
export default defineComponent({
  name: 'ToolsLocalIpAddress',
  setup() {
    // ---- 探测状态：候选地址 / 运行中 / 错误 ----
    const { t } = useI18n()
    const candidates = ref<CandidateInfo[]>([])
    const running = ref(false)
    const error = ref('')

    // ---- 地址探测：WebRTC/接口多源收集候选 IP（去重写入）----
    const detect = () => {
      error.value = ''
      candidates.value = []
      running.value = true
      const pc = new RTCPeerConnection({ iceServers: [] })
      pc.createDataChannel('probe')
      pc.onicecandidate = (event) => {
        if (!event.candidate) {
          running.value = false
          pc.close()
          if (!candidates.value.length) error.value = t('tools.ui.ipNoCandidates')
          return
        }
        const candidate = event.candidate.candidate
        const match = candidate.match(/candidate:\S+ \d \S+ \d+ (\S+) \d+/)
        if (!match) return
        const address = match[1]
        if (address.includes('.local')) {
          pushUnique(address, t('tools.ui.ipKindMdns'), 'IPv4')
        } else if (address.includes(':')) {
          pushUnique(address, t('tools.ui.ipKindLocal'), 'IPv6')
        } else {
          pushUnique(address, t('tools.ui.ipKindLocal'), 'IPv4')
        }
      }
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch((e) => {
          error.value = t('tools.ui.ipDetectFailed', { message: (e as Error).message })
          running.value = false
        })
    }

    const pushUnique = (address: string, kind: CandidateInfo['kind'], family: CandidateInfo['family']) => {
      if (candidates.value.some((c) => c.address === address)) return
      candidates.value = [...candidates.value, { address, kind, family }]
    }

    return () => (
      <ToolPageShell title={t('tools.item.local-ip-address.title')} description={t('tools.item.local-ip-address.desc')}>
        <div class="tool-plain__panel">
          <Button type="primary" loading={running.value} onClick={detect}>{t('tools.ui.ipRedetect')}</Button>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : candidates.value.length ? (
            <div class="unit-pane__grid">
              {candidates.value.map((c) => (
                <button
                  key={c.address}
                  class="unit-pane__row"
                  onClick={() => copyText(c.address, t('tools.ui.copiedAddress'))}
                >
                  <span class="unit-pane__row-name">
                    {c.family} · {c.kind}
                  </span>
                  <span class="unit-pane__row-value">{c.address}</span>
                </button>
              ))}
            </div>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.ipClickDetect')}</p>
          )}
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Tag>{t('tools.ui.ipPublicExcluded')}</Tag>
            <Tag color="orange">{t('tools.ui.ipChromeMdns')}</Tag>
          </div>
          <p class="tool-plain__label">
            {t('tools.ui.ipNote')}
          </p>
        </div>
      </ToolPageShell>
    )
  }
})

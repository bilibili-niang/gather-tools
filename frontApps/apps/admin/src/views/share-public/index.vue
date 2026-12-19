<!--
  Share 公开详情页（无需登录）
  Story: ENG-203
  来源：.docs/08-21/12-Resume-Share-P1交付包.md §3.7
-->
<template>
  <div class="share-public">
    <div v-if="loading" class="share-public__state">
      <span class="share-public__loading" />
      <p>{{ t('sharePublic.public.loading') }}</p>
    </div>

    <div v-else-if="errorMsg" class="share-public__state share-public__state--error">
      <p>{{ errorMsg }}</p>
      <button class="share-public__btn" @click="goHome">{{ t('sharePublic.card.error.backHome') }}</button>
    </div>

    <article v-else class="share-public__card">
      <header class="share-public__head">
        <span class="share-public__platform">{{ platformLabel }}</span>
        <h1 class="share-public__title">{{ data.title }}</h1>
        <div v-if="data.linkStatus !== undefined && data.linkStatus !== LINK_STATUS.UNCHECKED" class="share-public__link-status">
          <span
            class="share-public__link-badge"
            :class="`share-public__link-badge--${LINK_STATUS_LABEL[data.linkStatus]?.color || 'default'}`"
          >
            {{ t(LINK_STATUS_LABEL[data.linkStatus]?.labelKey || 'sharePublic.public.unknownStatus') }}
          </span>
          <span v-if="data.linkCheckedAt" class="share-public__link-checked">
            {{ t('sharePublic.detail.lastChecked', { time: formatTime(data.linkCheckedAt) }) }}
          </span>
        </div>
      </header>

      <dl class="share-public__meta">
        <div v-if="data.extractCode">
          <dt>{{ t('sharePublic.card.fExtract') }}</dt>
          <dd>
            <code>{{ data.extractCode }}</code>
            <button class="share-public__btn-mini" @click="copy(data.extractCode || '', t('sharePublic.card.fExtract'))">
              {{ t('sharePublic.public.copy') }}
            </button>
          </dd>
        </div>
        <div>
          <dt>{{ t('sharePublic.detail.viewCount') }}</dt>
          <dd>{{ data.viewCount }}</dd>
        </div>
        <div>
          <dt>{{ t('sharePublic.detail.createdAt') }}</dt>
          <dd>{{ formatTime(data.createdAt) }}</dd>
        </div>
      </dl>

      <a class="share-public__open" :href="data.url" target="_blank" rel="noopener">
        {{ t('sharePublic.card.openLink') }}
      </a>
    </article>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import request from '@/api/request'
import { LINK_STATUS, PLATFORM_LABELS } from '@pkg/config'
import { copyText } from '@pkg/utils'
import { formatDate } from '@pkg/core'
import { useSeoMeta } from '@/composables/useSeoMeta'
import { useLocale } from '@/composables/useLocale'
import { withLocalePrefix } from '@/locales/localeUrl'

// ---- 数据类型 / 链接状态文案映射 ----
interface SharePublicData {
  id: string
  title: string
  url: string
  extractCode: string | null
  platform: string
  viewCount: number
  createdAt: string
  /** 链接健康状态：0=未检测 / 1=有效 / 2=失效 / 3=检测异常 */
  linkStatus: number
  /** 最后一次复检时间 */
  linkCheckedAt: string | null
}

// LINK_STATUS 常量由 @/constants/share 提供（前端 B6 去重） as const

const LINK_STATUS_LABEL: Record<number, { labelKey: string; color: string }> = {
  [LINK_STATUS.UNCHECKED]: { labelKey: 'sharePublic.public.statusUnchecked', color: 'default' },
  [LINK_STATUS.VALID]: { labelKey: 'sharePublic.public.statusValid', color: 'green' },
  [LINK_STATUS.INVALID]: { labelKey: 'sharePublic.public.statusInvalid', color: 'red' },
  [LINK_STATUS.ERROR]: { labelKey: 'sharePublic.public.statusError', color: 'orange' }
}

const { t } = useI18n()
const { locale } = useLocale()
const route = useRoute()
const router = useRouter()

// P5 SEO：公开分享页此前完全没有 head 文案，补多语 title/description（三语 alternates 由 useSeoMeta 自动生成）
useSeoMeta(() => ({
  title: data.value?.title ? t('seo.shareDetailTitle', { title: data.value.title }) : t('seo.sharePublicTitle'),
  description: data.value?.title
    ? t('seo.shareDetailDescription', { title: data.value.title })
    : t('seo.sharePublicDescription'),
  url: `/s/${String(route.params.urlHash || '')}`,
  type: 'website',
  siteName: t('seo.siteName')
}))
// ---- 页面状态：数据 / 平台名 / 加载与错误态 ----
const data = ref<SharePublicData>({} as SharePublicData)
const platformLabel = computed(() => PLATFORM_LABELS[data.value?.platform] || data.value?.platform || '')
const loading = ref(true)
const errorMsg = ref('')

// ---- 数据加载：hash 格式校验 → 拉取公开分享（错误分态展示）----
async function load() {
  const urlHash = String(route.params.urlHash || '')
  if (!/^[a-f0-9]{64}$/.test(urlHash)) {
    errorMsg.value = t('sharePublic.public.badHash')
    loading.value = false
    return
  }
  try {
    // request 实例泛型 T 即响应体 data 字段类型（ResponseData<T>），resp.data 运行时就是 SharePublicData 本体
    const resp = await request.get<SharePublicData>(`/share/public/by-hash/${urlHash}`)
    if (!resp?.data) {
      errorMsg.value = t('sharePublic.public.notFound')
    } else {
      data.value = resp.data
    }
  } catch (e: unknown) {
    const err = e as { msg?: string; message?: string }
    errorMsg.value = err.msg || err.message || t('sharePublic.public.loadFail')
  } finally {
    loading.value = false
  }
}

// ---- 辅助：时间格式化（北京时间）/ 带反馈复制 / 返回首页 ----
function formatTime(t: string): string {
  // 统一走 @pkg/core formatDate：北京时间输出（原 toLocaleString 为浏览器时区 + 斜杠格式）
  return formatDate(t) || t
}

async function copy(text: string, label: string) {
  // 复制必须有反馈（2026-10-09 移动端审查：触屏用户此前成功失败都无感知）
  await copyText(text, t('sharePublic.public.copied', { label }))
}

function goHome() {
  router.push(withLocalePrefix('/landing', locale.value))
}

onMounted(load)
</script>

<style scoped lang="scss">
@import './index.scss';
</style>
import { onMounted, onScopeDispose, toValue, watchEffect, type MaybeRefOrGetter } from 'vue'
import { i18n, type AppLocale } from '@/locales'
import { OG_LOCALE, localeAlternates, withLocalePrefix } from '@/locales/localeUrl'

/**
 * SEO meta 选项
 */
export interface SeoMetaOptions {
  /** 必填：页面标题（同时更新 document.title） */
  title: string
  /** 必填：页面描述 */
  description: string
  /** 关键词数组 */
  keywords?: string[]
  /** 分享图 URL（og:image / twitter:image；null 视同无图，消费侧按 truthy 判定） */
  image?: string | null
  /** 页面 URL（og:url / canonical） */
  url?: string
  /** og:type，默认 'website' */
  type?: 'website' | 'article' | 'profile'
  /** og:site_name */
  siteName?: string
  /** og:locale，默认按当前 i18n locale 映射（P5 SEO D4） */
  locale?: string
  /** hreflang alternates；不传时按 url（或当前路径）自动生成三语版本 */
  alternates?: Array<{ hreflang: string; href: string }>
  /** 文章作者 */
  author?: string
  /** 发布时间（ISO 8601） */
  publishedTime?: string
  /** 修改时间（ISO 8601） */
  modifiedTime?: string
  /** 是否不索引 */
  noindex?: boolean
  /** 是否不跟踪 */
  nofollow?: boolean
}

/** 支持的 meta 名称到属性名的映射 */
type MetaSpec = {
  /** attr: name / property / http-equiv */
  attr: 'name' | 'property' | 'http-equiv'
  /** attr 值 */
  attrValue: string
  /** meta 的 content */
  content: string
  /** 是否为 link 标签（canonical / alternate） */
  link?: { rel: string; href: string; hreflang?: string }
  /** 还原用的快照键（用于 onUnmounted 恢复） */
  snapshotKey: string
  /** 是否是 title 标签 */
  isTitle?: boolean
}

/** 内部快照：记录进入页面前的 meta/link 原始值 */
type Snapshot = {
  existed: boolean
  attr?: string
  attrValue?: string
  content?: string
}

/**
 * 将相对路径补全为当前站点绝对地址。
 *
 * 页面级调用方传的 `url` 一律是路由相对路径（如 `/landing`、`/share/detail/:id`），
 * 直接写进 canonical / og:url 会产出相对 URL——搜索引擎与分享卡片都解析不了，
 * 且两站（www / zandian）各自需要指向自己的域名。
 * 绝对地址（含 `://`）原样返回。
 */
const toAbsoluteUrl = (url: string): string => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url
  return `${location.origin}${url.startsWith('/') ? '' : '/'}${url}`
}

/**
 * 将 SeoMetaOptions 展开为需要操作 DOM 的 spec 列表
 */
const buildSpecs = (options: SeoMetaOptions): MetaSpec[] => {
  const specs: MetaSpec[] = []
  // 页面 URL 统一补全为绝对地址（canonical / og:url 共用同一份）
  const pageUrl = options.url ? toAbsoluteUrl(options.url) : undefined

  // title
  specs.push({
    attr: 'name',
    attrValue: 'title',
    content: options.title,
    snapshotKey: '__title__',
    isTitle: true
  })

  // description
  specs.push({
    attr: 'name',
    attrValue: 'description',
    content: options.description,
    snapshotKey: 'name:description'
  })

  // keywords（数组用逗号拼接）
  if (options.keywords && options.keywords.length > 0) {
    specs.push({
      attr: 'name',
      attrValue: 'keywords',
      content: options.keywords.join(','),
      snapshotKey: 'name:keywords'
    })
  }

  // author
  if (options.author) {
    specs.push({
      attr: 'name',
      attrValue: 'author',
      content: options.author,
      snapshotKey: 'name:author'
    })
  }

  // robots（noindex / nofollow 合并）
  if (options.noindex !== undefined || options.nofollow !== undefined) {
    const noindex = options.noindex ? 'noindex' : 'index'
    const nofollow = options.nofollow ? 'nofollow' : 'follow'
    specs.push({
      attr: 'name',
      attrValue: 'robots',
      content: `${noindex}, ${nofollow}`,
      snapshotKey: 'name:robots'
    })
  }

  // og:*
  const ogType = options.type ?? 'website'
  const ogLocale = options.locale ?? 'zh_CN'

  specs.push({ attr: 'property', attrValue: 'og:title', content: options.title, snapshotKey: 'property:og:title' })
  specs.push({
    attr: 'property',
    attrValue: 'og:description',
    content: options.description,
    snapshotKey: 'property:og:description'
  })
  specs.push({ attr: 'property', attrValue: 'og:type', content: ogType, snapshotKey: 'property:og:type' })
  specs.push({ attr: 'property', attrValue: 'og:locale', content: ogLocale, snapshotKey: 'property:og:locale' })

  if (pageUrl) {
    specs.push({ attr: 'property', attrValue: 'og:url', content: pageUrl, snapshotKey: 'property:og:url' })
  }
  if (options.image) {
    specs.push({
      attr: 'property',
      attrValue: 'og:image',
      content: options.image,
      snapshotKey: 'property:og:image'
    })
  }
  if (options.siteName) {
    specs.push({
      attr: 'property',
      attrValue: 'og:site_name',
      content: options.siteName,
      snapshotKey: 'property:og:site_name'
    })
  }
  if (options.publishedTime) {
    specs.push({
      attr: 'property',
      attrValue: 'article:published_time',
      content: options.publishedTime,
      snapshotKey: 'property:article:published_time'
    })
  }
  if (options.modifiedTime) {
    specs.push({
      attr: 'property',
      attrValue: 'article:modified_time',
      content: options.modifiedTime,
      snapshotKey: 'property:article:modified_time'
    })
  }
  if (options.author) {
    specs.push({
      attr: 'property',
      attrValue: 'article:author',
      content: options.author,
      snapshotKey: 'property:article:author'
    })
  }

  // twitter:*
  specs.push({
    attr: 'name',
    attrValue: 'twitter:card',
    content: options.image ? 'summary_large_image' : 'summary',
    snapshotKey: 'name:twitter:card'
  })
  specs.push({
    attr: 'name',
    attrValue: 'twitter:title',
    content: options.title,
    snapshotKey: 'name:twitter:title'
  })
  specs.push({
    attr: 'name',
    attrValue: 'twitter:description',
    content: options.description,
    snapshotKey: 'name:twitter:description'
  })
  if (options.image) {
    specs.push({
      attr: 'name',
      attrValue: 'twitter:image',
      content: options.image,
      snapshotKey: 'name:twitter:image'
    })
  }

  // canonical link
  if (pageUrl) {
    specs.push({
      attr: 'name',
      attrValue: '',
      content: '',
      snapshotKey: 'link:canonical',
      link: { rel: 'canonical', href: pageUrl }
    })
  }

  // hreflang alternates（P5 SEO D4）：全局守卫已注入一份，这里只同步 href；
  // 卸载不还原，避免组件卸载把守卫刚写入的新 URL 覆盖回旧值
  for (const alt of options.alternates ?? []) {
    specs.push({
      attr: 'name',
      attrValue: '',
      content: '',
      snapshotKey: `link:alternate:${alt.hreflang}`,
      link: { rel: 'alternate', href: alt.href, hreflang: alt.hreflang }
    })
  }

  return specs
}

/**
 * 找到对应 spec 的已有 meta 元素（按 attr 优先级查找，避免重名冲突）
 */
const findMetaElement = (head: HTMLHeadElement, attr: string, attrValue: string): HTMLMetaElement | null => {
  const selector = `${attr}="${attrValue}"`
  return head.querySelector<HTMLMetaElement>(`meta[${selector}]`)
}

/**
 * 找到对应 canonical link
 */
const findLinkElement = (head: HTMLHeadElement, rel: string, href: string, hreflang?: string): HTMLLinkElement | null => {
  const selector = `link[rel="${rel}"][href="${href}"]${hreflang ? `[hreflang="${hreflang}"]` : ''}`
  return head.querySelector<HTMLLinkElement>(selector)
}

/**
 * 设置 / 更新 meta 标签。如果不存在则创建，存在则更新 content。
 * 返回一个 restore 函数，用于在 unmount 时还原。
 */
const applySpec = (head: HTMLHeadElement, spec: MetaSpec): (() => void) => {
  // title 单独处理
  if (spec.isTitle) {
    const prevTitle = document.title
    document.title = spec.content
    return () => {
      document.title = prevTitle
    }
  }

  // canonical / alternate link
  if (spec.link) {
    const { rel, href, hreflang } = spec.link
    const existing = findLinkElement(head, rel, href, hreflang)
    const snapshot: Snapshot = existing
      ? { existed: true, attr: 'rel', attrValue: rel, content: href }
      : { existed: false }

    if (!existing) {
      const el = document.createElement('link')
      el.setAttribute('rel', rel)
      el.setAttribute('href', href)
      if (hreflang) el.setAttribute('hreflang', hreflang)
      head.appendChild(el)
      return () => {
        // hreflang 由路由守卫全局托管，组件卸载不删（否则下一页 href 会被清掉）
        if (hreflang) return
        const cur = findLinkElement(head, rel, href)
        if (cur) cur.remove()
      }
    } else {
      return () => {
        // 我们没改它的属性，卸载时不需要做什么
        void snapshot
      }
    }
  }

  // meta 标签
  const existing = findMetaElement(head, spec.attr, spec.attrValue)
  if (existing) {
    const snapshot: Snapshot = {
      existed: true,
      attr: spec.attr,
      attrValue: spec.attrValue,
      content: existing.getAttribute('content') ?? ''
    }
    existing.setAttribute('content', spec.content)
    return () => {
      const cur = findMetaElement(head, spec.attr, spec.attrValue)
      if (cur && snapshot.content !== null) {
        cur.setAttribute('content', snapshot.content ?? '')
      }
    }
  } else {
    const el = document.createElement('meta')
    el.setAttribute(spec.attr, spec.attrValue)
    el.setAttribute('content', spec.content)
    head.appendChild(el)
    return () => {
      const cur = findMetaElement(head, spec.attr, spec.attrValue)
      if (cur) cur.remove()
    }
  }
}

/**
 * 更新页面的 SEO meta 标签。
 *
 * - 组件挂载时设置 meta 标签
 * - 组件卸载时恢复之前的 meta 标签（不污染下一个页面）
 * - 已存在的 meta 标签不重复创建
 * - 支持 SSR/SSG：没有 document 时 noop
 * - 支持响应式参数（ref / getter），参数变化时自动同步
 *
 * @example
 * ```ts
 * useSeoMeta({
 *   title: '登录',
 *   description: '登录账号',
 *   keywords: ['简历', '登录'],
 *   image: '/og.png',
 *   url: 'https://example.com/login'
 * })
 * ```
 */
export function useSeoMeta(options: MaybeRefOrGetter<SeoMetaOptions>): void {
  let restoreFns: Array<() => void> = []
  let cleanup: (() => void) | null = null

  const apply = () => {
    // 卸载上一次的
    if (cleanup) {
      cleanup()
      cleanup = null
    }

    // SSR/SSG：没有 document，直接 noop
    if (typeof document === 'undefined' || !document.head) {
      return
    }

    const raw = toValue(options)
    const currentLocale = i18n.global.locale.value as AppLocale
    // P5 SEO D4：og:locale 随语言切换；canonical 跟随 URL 前缀；
    // alternates 未显式传入时按当前路径生成三语版本（zh 无前缀）
    const pagePath = raw.url ?? (typeof location !== 'undefined' ? location.pathname : '/')
    const opts: SeoMetaOptions = {
      ...raw,
      locale: raw.locale ?? OG_LOCALE[currentLocale] ?? 'zh_CN',
      url: withLocalePrefix(pagePath, currentLocale),
      alternates: raw.alternates ?? localeAlternates(pagePath)
    }
    const head = document.head
    const specs = buildSpecs(opts)
    restoreFns = specs.map((spec) => applySpec(head, spec))

    cleanup = () => {
      restoreFns.forEach((fn) => {
        try {
          fn()
        } catch {
          /* ignore */
        }
      })
      restoreFns = []
    }
  }

  // 立即同步一次（保证 onMounted 之前如果 SSR 已经有 head 也能生效；同时让 watchEffect 触发初始）
  watchEffect(() => {
    apply()
  })

  onMounted(() => {
    // watchEffect 已经在 setup 时跑过一次；onMounted 这里再跑一次确保 mount 之后也同步
    apply()
  })

  // 用 onScopeDispose 统一管理卸载（兼容 setup 外的 effect scope）
  onScopeDispose(() => {
    if (cleanup) {
      cleanup()
      cleanup = null
    }
  })
}

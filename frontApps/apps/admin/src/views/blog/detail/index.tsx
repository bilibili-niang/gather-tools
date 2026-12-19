/**
 * 博客详情页（C 端公开）——2026-10-15 对齐掘金详情页
 * 两栏布局：正文 ~700px + 右侧 sticky 边栏（作者卡 / 目录 TOC / 相关文章）
 * 文末互动栏（点赞/收藏/评论）+ 悬浮点赞球 + 代码块 hover 复制 + 移动端 768 边栏折叠
 */
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { useSeoMeta } from "@/composables/useSeoMeta";
import { Button, Empty, Icon, Spin } from "@pkg/ui";
import { formatDate } from "@pkg/core";
import { copyText, writeClipboard } from "@pkg/utils";
import { MarkdownRender } from "@pkg/markdown";
import type { MarkdownConfig } from "@pkg/markdown";
import LandingHeader from "@/components/landing/LandingHeader";
import { useAuthStore } from "@/store/auth";
import { openLoginModal } from "@/composables/authFlow";
import {
  getBlogArticleDetail,
  getBlogRelated,
  toggleBlogFavorite,
  toggleBlogLike,
  type BlogTagItem,
} from "@/api/blog";
import type { BlogArticleDetailData } from "@/api/blog";
import { blogCategoryName } from "@/constants/blog";
import CommentSection from "./components/CommentSection";
import "./index.scss";

export const routeMeta = {
  title: "文章详情",
  requiresAuth: false,
  hideInMenu: true,
  purePage: true,
};

/** 排版配置：颜色一律引用 --ice 变量（明暗主题自动跟随），数值为 px */
const detailMarkdownConfig: MarkdownConfig = {
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  paragraphGap: 14,
  heading: {
    h1: { fontSize: 26, fontWeight: 700, color: "var(--color-text-base)", marginTop: 28, marginBottom: 14 },
    h2: { fontSize: 22, fontWeight: 650, color: "var(--color-text-base)", marginTop: 26, marginBottom: 12 },
    h3: { fontSize: 18, fontWeight: 600, color: "var(--color-text-base)", marginTop: 22, marginBottom: 10 },
    h4: { fontSize: 16, fontWeight: 600, color: "var(--color-text-base)", marginTop: 18, marginBottom: 8 },
  },
  list: {
    indent: 22,
    itemGap: 6,
    bulletColor: "var(--board-blog-accent)",
  },
  code: {
    background: "var(--ice-color-bg-200)",
    borderRadius: 6,
    padding: 12,
    fontSize: 13,
  },
  blockquote: {
    borderColor: "var(--board-blog-accent)",
    borderWidth: 3,
    background: "var(--ice-color-bg-200)",
    padding: 12,
  },
  link: {
    color: "var(--board-blog-accent)",
    underline: true,
  },
  hr: {
    color: "var(--color-border-split)",
    height: 1,
    marginY: 24,
  },
};

interface TocItem {
  level: 2 | 3;
  text: string;
  id: string;
}

export default defineComponent({
  name: "BlogDetail",
  setup() {
    // ---- 路由 / 登录态 / 文章与加载状态 ----
    const { t } = useI18n();
    const route = useRoute();
    const router = useRouter();
    const articleId = computed(() => route.params.id as string);
    const authStore = useAuthStore();
    const isLogin = () => !!authStore.userInfo?.id;

    const loading = ref(true);
    const notFound = ref(false);
    /** 请求 reject（网络错误/5xx）错误态：区别于 notFound（文章不存在），可重试 */
    const loadError = ref(false);
    const article = ref<BlogArticleDetailData>();

    // P5 SEO：文章详情 title/description/og:locale 随语言切换（此前只写 document.title）
    useSeoMeta(() => {
      const val = article.value
      const title = val?.title || t('seo.siteName')
      const description = String(val?.summary ?? val?.content ?? '').replace(/<[^>]+>/g, '').slice(0, 160)
      return {
        title: t('seo.blogDetailTitle', { title }),
        description: description || t('seo.blogDetailDescription', { title }),
        url: `/blog/detail/${articleId.value}`,
        type: 'article',
        siteName: t('seo.siteName')
      }
    })

    // ---- 互动 ----
    const liked = ref(false);
    const likeCount = ref(0);
    const favorited = ref(false);
    const favoritedCount = ref(0);
    const likeBusy = ref(false);
    const favBusy = ref(false);

    // ---- TOC / 代码复制 / 悬浮球 ----
    const contentRef = ref<HTMLElement | null>(null);
    const pageRef = ref<HTMLElement | null>(null);
    const toc = ref<TocItem[]>([]);
    const activeTocId = ref("");
    const showLikeBall = ref(false);
    const ballBurst = ref(false);
    // TOC spy 已改为 onPageScroll 内计算（IO 对自定义滚动容器不稳，弃用）
    let copyHandlerBound = false;

    const related = ref<Array<{ id: string; title: string; readCount: number; publishedAt: string | null }>>([]);
    const commentCount = ref(0);

    // ---- 派生计算 / 编辑入口 / 登录拦截 ----
    // 编辑入口：仅作者本人可见（归属校验后端强制，这里只做显隐）
    const isAuthor = computed(
      () => !!article.value?.authorId && article.value.authorId === authStore.userInfo?.id,
    );
    const goEdit = () => router.push(`/blog/edit?id=${article.value!.id}`);

    const readMinutes = computed(() =>
      article.value?.wordCount ? Math.max(1, Math.ceil(article.value.wordCount / 400)) : null,
    );

    const requireLoginThen = (fn: () => void) => {
      if (!isLogin()) {
        openLoginModal();
        return;
      }
      fn();
    };

    /** 代码块：渲染后 DOM 扫描，包 wrapper + 悬浮复制按钮（marked 输出 pre>code） */
    const enhanceCodeBlocks = () => {
      const root = contentRef.value;
      if (!root || copyHandlerBound) return;
      copyHandlerBound = true;
      for (const pre of Array.from(root.querySelectorAll("pre"))) {
        if (pre.parentElement?.classList.contains("blog-code-wrap")) continue;
        const wrap = document.createElement("div");
        wrap.className = "blog-code-wrap";
        pre.before(wrap);
        wrap.appendChild(pre);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "blog-code-wrap__copy";
        btn.textContent = t('blog.detail.copy');
        btn.addEventListener("click", async () => {
          const ok = await writeClipboard(pre.textContent ?? "");
          btn.textContent = ok ? t('blog.detail.copied') : t('blog.detail.copyFail');
          setTimeout(() => (btn.textContent = t('blog.detail.copy')), 1500);
        });
        wrap.appendChild(btn);
      }
    };

    /** TOC：从渲染后 DOM 提取 h2/h3（打 id）+ IntersectionObserver spy 高亮 */
    const buildToc = () => {
      const root = contentRef.value;
      if (!root) return;
      const heads = Array.from(root.querySelectorAll("h2, h3")) as HTMLElement[];
      toc.value = heads.map((h, i) => {
        const id = `blog-toc-${i}`;
        h.id = id;
        return { level: (h.tagName === "H2" ? 2 : 3) as 2 | 3, text: h.textContent ?? "", id };
      });
      if (!heads.length) return;
      // spy 在 onPageScroll 内计算（IntersectionObserver 对自定义滚动容器 root 表现不稳，实测弃用）
    };

    const scrollToToc = (id: string) => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    };

    /** 悬浮点赞球：滚过标题后出现（与正文滚动联动） */
    const onPageScroll = () => {
      const page = pageRef.value;
      const head = document.querySelector(".blog-detail__title");
      if (!page || !head) return;
      showLikeBall.value = page.scrollTop > (head.getBoundingClientRect().top + page.scrollTop);
      // TOC spy：当前滚动位置下第一个未滚过的标题即高亮章节
      let current = "";
      for (const t of toc.value) {
        const el = document.getElementById(t.id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - page.getBoundingClientRect().top <= 90) current = t.id;
        else break;
      }
      activeTocId.value = current;
    };

    const toggleLike = () => {
      requireLoginThen(async () => {
        if (likeBusy.value || !article.value) return;
        likeBusy.value = true;
        try {
          const res = await toggleBlogLike(article.value.id);
          if (res?.isSuccess()) {
            const data = res.getData();
            if (!data) return;
            liked.value = data.liked;
            likeCount.value = data.likeCount;
            if (data.liked) {
              ballBurst.value = true;
              setTimeout(() => (ballBurst.value = false), 700);
            }
          }
        } finally {
          likeBusy.value = false;
        }
      });
    };

    const toggleFavorite = () => {
      requireLoginThen(async () => {
        if (favBusy.value || !article.value) return;
        favBusy.value = true;
        try {
          const res = await toggleBlogFavorite(article.value.id);
          if (res?.isSuccess()) {
            const data = res.getData();
            if (!data) return;
            favorited.value = data.favorited;
            favoritedCount.value = data.favoritedCount;
          }
        } finally {
          favBusy.value = false;
        }
      });
    };

    const copyLink = async () => {
      await copyText(window.location.href, t('blog.detail.linkCopied'));
    };

    // ---- 数据加载：正文详情 + 相关文章增强 ----
    const fetchDetail = async () => {
      loading.value = true;
      loadError.value = false;
      notFound.value = false;
      const anon = localStorage.getItem("blog-anon-uid") ?? undefined;
      try {
        const res = await getBlogArticleDetail(articleId.value, anon || undefined);
        // 失败（不存在/未发布等）toast 已由 api 层统一提示，这里进 notFound 态
        if (!res?.isSuccess()) {
          notFound.value = true;
          return;
        }
        const data = res.getData();
        if (!data) {
          notFound.value = true;
          return;
        }
        article.value = data;
        liked.value = !!data.isLiked;
        likeCount.value = data.likeCount ?? 0;
        favorited.value = !!data.isFavorited;
        favoritedCount.value = data.favoritedCount ?? 0;
        commentCount.value = data.commentCount ?? 0;
        // title/description/og:locale 交给上方 useSeoMeta（P5 SEO，随语言切换）
        // 匿名 uid（阅读数防刷；首次生成）
        if (!localStorage.getItem("blog-anon-uid")) {
          localStorage.setItem("blog-anon-uid", crypto.randomUUID?.() ?? String(Date.now()));
        }
        await nextTick();
        enhanceCodeBlocks();
        buildToc();
      } finally {
        loading.value = false;
      }
      const rel = await getBlogRelated(articleId.value);
      // 相关文章为增强模块，失败 toast 已由 api 层统一提示，不影响正文展示
      if (rel?.isSuccess()) related.value = rel.getData() ?? [];
    };

    // ---- 生命周期：首屏加载 + 滚动监听 ----
    onMounted(() => {
      void fetchDetail();
      pageRef.value?.addEventListener("scroll", onPageScroll, { passive: true });
    });
    onBeforeUnmount(() => {
      pageRef.value?.removeEventListener("scroll", onPageScroll);
    });

    // ---- 跳转辅助 / 渲染片段 / 主渲染 ----
    const goList = () => router.push("/blog");
    const goAuthorArticles = () => {
      void router.push({ path: "/blog", query: article.value?.authorName ? { keyword: article.value.authorName } : {} });
    };

    /** 右侧相关文章块（与正文尾部共用渲染） */
    const renderRelated = () =>
      related.value.length === 0 ? null : (
        <div class="blog-detail__card">
          <div class="blog-detail__card-title">{t('sharePublic.blog.related')}</div>
          {related.value.map((r) => (
            <div key={r.id} class="blog-related__item" onClick={() => router.push(`/blog/detail/${r.id}`)}>
              <span class="blog-related__title">{r.title}</span>
              <span class="blog-related__read">{t('sharePublic.blog.reads', { n: r.readCount })}</span>
            </div>
          ))}
        </div>
      );

    return () => {
      const d = article.value;
      return (
        <div ref={pageRef} class="blog-page blog-detail-page">
          <LandingHeader />
          <main class="blog-page__main">
            {loading.value ? (
              <div class="blog-page__state">
                <Spin />
              </div>
            ) : loadError.value ? (
              <div class="blog-page__state">
                <Empty description={t('sharePublic.blog.loadFail')} />
                <Button type="primary" onClick={() => void fetchDetail()}>
                  {t('sharePublic.blog.retry')}
                </Button>
              </div>
            ) : !d || notFound.value ? (
              <div class="blog-page__state">
                <Empty description={t('sharePublic.blog.notFound')} />
                <Button type="primary" onClick={goList}>
                  {t('sharePublic.blog.backToList')}
                </Button>
              </div>
            ) : (
              <div class="blog-detail-layout">
                {/* 左：正文 */}
                <article class="blog-detail">
                  <Button class="blog-detail__back" onClick={() => router.back()}>
                    <Icon name="back" />
                    {t('sharePublic.blog.backToList')}
                  </Button>
                  <h1 class="blog-detail__title">{d.title}</h1>
                  <div class="blog-detail__meta">
                    <span class="blog-detail__meta-author">{d.authorName}</span>
                    <span class="blog-detail__meta-dot">·</span>
                    <span>{formatDate(d.publishedAt ?? '', "YYYY-MM-DD HH:mm")}</span>
                    <span class="blog-detail__meta-dot">·</span>
                    <span>{t('sharePublic.blog.reads', { n: d.readCount })}</span>
                    {readMinutes.value ? (
                      <>
                        <span class="blog-detail__meta-dot">·</span>
                        <span>{t('sharePublic.blog.readMinutes', { n: readMinutes.value })}</span>
                      </>
                    ) : null}
                    {isAuthor.value && (
                      <Button type="link" size="small" class="blog-detail__edit" onClick={goEdit}>
                        {t('sharePublic.blog.edit')}
                      </Button>
                    )}
                  </div>
                  {d.category ? <div class="blog-detail__category">{blogCategoryName(d.category)}</div> : null}
                  {d.coverUrl ? <img class="blog-detail__cover" src={d.coverUrl} alt={d.title} /> : null}
                  <div ref={contentRef}>
                    <MarkdownRender class="blog-detail__content" content={d.content} config={detailMarkdownConfig} />
                  </div>

                  {/* 文末互动栏 */}
                  <div class="blog-detail__actions">
                    <button
                      type="button"
                      class={["blog-action", liked.value && "blog-action--liked"]}
                      onClick={toggleLike}
                    >
                      👍 {t('sharePublic.blog.like')} {likeCount.value > 0 ? likeCount.value : ''}
                    </button>
                    <button
                      type="button"
                      class={["blog-action", favorited.value && "blog-action--favorited"]}
                      onClick={toggleFavorite}
                    >
                      ★ {t('sharePublic.blog.favorite')} {favoritedCount.value > 0 ? favoritedCount.value : ''}
                    </button>
                    <button type="button" class="blog-action" onClick={copyLink}>
                      🔗 {t('sharePublic.blog.copyLink')}
                    </button>
                  </div>

                  {/* 正文尾部相关文章 */}
                  {renderRelated()}

                  {/* 评论区 */}
                  <CommentSection
                    articleId={articleId.value}
                    commentCount={commentCount.value}
                    onCountChange={(n: number) => (commentCount.value = n)}
                  />
                </article>

                {/* 右：sticky 边栏 */}
                <aside class="blog-detail__aside">
                  <div class="blog-detail__card blog-detail__author">
                    <div class="blog-detail__author-avatar">{d.authorName.slice(0, 1)}</div>
                    <div class="blog-detail__author-name">{d.authorName}</div>
                    <div class="blog-detail__author-desc">{t('sharePublic.blog.officialEditor')}</div>
                    <Button size="small" block onClick={goAuthorArticles}>
                      {t('sharePublic.blog.authorArticles')}
                    </Button>
                  </div>

                  {toc.value.length > 0 && (
                    <div class="blog-detail__card blog-detail__toc">
                      <div class="blog-detail__card-title">{t('sharePublic.blog.toc')}</div>
                      <div class="blog-toc">
                        {toc.value.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            class={[
                              "blog-toc__item",
                              `blog-toc__item--l${t.level}`,
                              activeTocId.value === t.id && "blog-toc__item--active",
                            ]}
                            onClick={() => scrollToToc(t.id)}
                          >
                            {t.text}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {renderRelated()}
                </aside>
              </div>
            )}

            {/* 悬浮点赞球（滚过标题后出现；登录守卫同互动栏） */}
            {d && showLikeBall.value && (
              <div class={["blog-like-ball", liked.value && "blog-like-ball--liked"]} onClick={toggleLike}>
                {ballBurst.value && <span class="blog-like-ball__burst">+1</span>}
                👍
              </div>
            )}
          </main>
        </div>
      );
    };
  },
});

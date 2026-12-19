/**
 * 评论区组件（2026-10-15 对齐掘金）
 * 发表框（登录态）+ 顶层评论分页（hot/new 排序）+ 二级回复平铺（@某人）+ 评论点赞
 * 未登录点互动 → openLoginModal()，登录后不自动补发动作（掘金同款）
 */
import { defineComponent, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Avatar, Button, Empty, Input } from "@pkg/ui";
import { formatDate } from "@pkg/core";
import { useAuthStore } from "@/store/auth";
import { openLoginModal } from "@/composables/authFlow";
import {
  addBlogComment,
  getBlogComments,
  toggleBlogCommentLike,
  type BlogCommentItem,
} from "@/api/blog";
import "./index.scss";

type SortKey = "hot" | "new";

export default defineComponent({
  name: "BlogCommentSection",
  props: {
    articleId: { type: String, required: true },
    /** 评论数（详情接口回填；发评后本地 +1 展示用） */
    commentCount: { type: Number, default: 0 },
  },
  emits: ["countChange"],
  setup(props, { emit }) {
    // ---- 登录态 / 评论列表状态 ----
    const { t } = useI18n()
    const authStore = useAuthStore();
    const isLogin = () => !!authStore.userInfo?.id;
    const myAvatar = () => authStore.userInfo?.avatar || "";

    const list = ref<BlogCommentItem[]>([]);
    const total = ref(0);
    const page = ref(1);
    const sort = ref<SortKey>("hot");
    const loading = ref(false);
    const inited = ref(false);

    // ---- 发表框 / 回复草稿状态 ----
    const draft = ref("");
    const sending = ref(false);
    /** 回复目标（顶层 id + 展示名）；null=发顶层 */
    const replyTarget = ref<{ parentId: string; name: string; isReply: boolean; replyId?: string } | null>(null);
    const replyDraft = ref("");
    const replySending = ref(false);

    // ---- 数据加载：评论分页（reset=重头加载，否则追加下一页） ----
    const load = async (reset: boolean) => {
      if (loading.value) return;
      loading.value = true;
      try {
        const next = reset ? 1 : page.value + 1;
        const res = await getBlogComments(props.articleId, {
          current: next,
          size: 10,
          sort: sort.value,
        });
        if (res?.isSuccess()) {
          const d = res.getData();
          if (d) {
            list.value = reset ? d.records : [...list.value, ...d.records];
            total.value = d.total;
            page.value = d.current;
            inited.value = true;
          }
        }
        // 失败 toast 已由 api 层统一提示，这里只流程退出
      } finally {
        loading.value = false;
      }
    };
    void load(true);

    // ---- 交互：排序切换 / 登录拦截 / 发表 / 回复 / 点赞 ----
    const switchSort = (key: SortKey) => {
      if (sort.value === key) return;
      sort.value = key;
      void load(true);
    };

    const requireLoginThen = (fn: () => void) => {
      if (!isLogin()) {
        openLoginModal();
        return;
      }
      fn();
    };

    const sendTop = () => {
      requireLoginThen(async () => {
        const content = draft.value.trim();
        if (!content) return;
        sending.value = true;
        try {
          const res = await addBlogComment(props.articleId, { content });
          if (res?.isSuccess()) {
            const created = res.getData();
            if (!created) return;
            list.value.unshift(created);
            total.value += 1;
            draft.value = "";
            emit("countChange", total.value);
          }
        } finally {
          sending.value = false;
        }
      });
    };

    const sendReply = (row: BlogCommentItem) => {
      requireLoginThen(async () => {
        const content = replyDraft.value.trim();
        if (!content) return;
        replySending.value = true;
        try {
          const target = replyTarget.value;
          const res = await addBlogComment(props.articleId, {
            content,
            parentId: target?.parentId ?? row.id,
            replyToName:
              target?.isReply && target.replyId
                ? row.replies.find((r) => r.id === target.replyId)?.authorName ?? row.authorName
                : undefined,
          });
          if (res?.isSuccess()) {
            const created = res.getData() as BlogCommentItem["replies"][number];
            if (!created) return;
            row.replies.push({ ...created, deleted: false });
            total.value += 1;
            replyDraft.value = "";
            replyTarget.value = null;
            emit("countChange", total.value);
          }
        } finally {
          replySending.value = false;
        }
      });
    };

    const likeComment = (item: { id: string; liked: boolean; likeCount: number }) => {
      requireLoginThen(async () => {
        const res = await toggleBlogCommentLike(item.id);
        if (res?.isSuccess()) {
          const data = res.getData();
          if (!data) return;
          item.liked = data.liked;
          item.likeCount = data.likeCount;
        }
      });
    };

    const startReplyTop = (row: BlogCommentItem) => {
      requireLoginThen(() => {
        replyTarget.value = { parentId: row.id, name: row.authorName, isReply: false };
      });
    };

    const startReplyReply = (row: BlogCommentItem, reply: { id: string; authorName: string }) => {
      requireLoginThen(() => {
        replyTarget.value = {
          parentId: row.id,
          name: reply.authorName,
          isReply: true,
          replyId: reply.id,
        };
      });
    };

    // ---- 渲染辅助 / 主渲染 ----
    const fmtTime = (iso: string) => formatDate(iso, "YYYY-MM-DD HH:mm");

    return () => (
      <div class="blog-comments">
        <div class="blog-comments__head">
          <span class="blog-comments__title">{t('blog.comment.title', { n: props.commentCount })}</span>
          <div class="blog-comments__sort">
            <button
              type="button"
              class={sort.value === "hot" && "blog-comments__sort-item--active"}
              onClick={() => switchSort("hot")}
            >
              {t('blog.comment.hot')}
            </button>
            <button
              type="button"
              class={sort.value === "new" && "blog-comments__sort-item--active"}
              onClick={() => switchSort("new")}
            >
              {t('blog.comment.new')}
            </button>
          </div>
        </div>

        {/* 发表框 */}
        <div class="blog-comments__composer">
          {isLogin() && myAvatar() ? (
            <img class="blog-comments__avatar" src={myAvatar()} alt="" />
          ) : (
            <div class="blog-comments__avatar blog-comments__avatar--placeholder">
              {(authStore.userInfo?.userName || t('blog.commentUi.avatarFallback'))[0]}
            </div>
          )}
          <Input
            type="textarea"
            placeholder={isLogin() ? t('blog.comment.composerPlaceholder') : t('blog.comment.loginPlaceholder')}
            value={draft.value}
            maxlength={1000}
            autoSize={{ minRows: 3, maxRows: 8 }}
            onInput={(e: { target: { value: string } }) => (draft.value = e.target.value)}
            onFocus={() => requireLoginThen(() => undefined)}
          />
          <div class="blog-comments__composer-foot">
            <span class="blog-comments__count-hint">{draft.value.length}/1000</span>
            <Button
              type="primary"
              size="small"
              disabled={!draft.value.trim()}
              loading={sending.value}
              onClick={sendTop}
            >
              {t('blog.comment.submit')}
            </Button>
          </div>
        </div>

        {/* 顶层评论 */}
        {inited.value && list.value.length === 0 ? (
          <Empty description={t('blog.comment.empty')} />
        ) : null}
        {list.value.map((row) => (
          <div key={row.id} class="blog-comments__item">
            <div class="blog-comments__row">
              <div class="blog-comments__avatar blog-comments__avatar--placeholder">
                {row.authorName[0]}
              </div>
              <div class="blog-comments__main">
                <div class="blog-comments__row-head">
                  <span class="blog-comments__author">{row.authorName}</span>
                  <span class="blog-comments__time">{fmtTime(row.createdAt)}</span>
                </div>
                <div class="blog-comments__content">{row.content}</div>
                <div class="blog-comments__ops">
                  <button
                    type="button"
                    class={row.liked && "blog-comments__liked"}
                    onClick={() => likeComment(row)}
                  >
                    👍 {row.likeCount > 0 ? row.likeCount : t('blog.comment.like')}
                  </button>
                  <button type="button" onClick={() => startReplyTop(row)}>
                    {t('blog.comment.reply')}
                  </button>
                </div>
                {/* 回复内联输入框 */}
                {replyTarget.value?.parentId === row.id && (
                  <div class="blog-comments__reply-box">
                    <Input
                      placeholder={t('blog.comment.replyPlaceholder', { name: replyTarget.value.name })}
                      value={replyDraft.value}
                      maxlength={1000}
                      onInput={(e: { target: { value: string } }) => (replyDraft.value = e.target.value)}
                      onPressEnter={() => sendReply(row)}
                    />
                    <Button
                      type="primary"
                      size="small"
                      loading={replySending.value}
                      onClick={() => sendReply(row)}
                    >
                      {t('blog.comment.reply')}
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {row.replies.length > 0 && (
              <div class="blog-comments__replies">
                {row.replies.map((r) => (
                  <div key={r.id} class="blog-comments__reply">
                    <div class="blog-comments__avatar blog-comments__avatar--sm blog-comments__avatar--placeholder">
                      {r.authorName[0]}
                    </div>
                    <div class="blog-comments__main">
                      <div class="blog-comments__row-head">
                        <span class="blog-comments__author">{r.authorName}</span>
                        {r.replyToName && <span class="blog-comments__reply-at">@{r.replyToName}</span>}
                        <span class="blog-comments__time">{fmtTime(r.createdAt)}</span>
                      </div>
                      <div class="blog-comments__content">{r.content}</div>
                      <div class="blog-comments__ops">
                        <button
                          type="button"
                          class={r.liked && "blog-comments__liked"}
                          onClick={() => likeComment(r)}
                        >
                          👍 {r.likeCount > 0 ? r.likeCount : t('blog.comment.like')}
                        </button>
                        <button type="button" onClick={() => startReplyReply(row, r)}>
                          {t('blog.comment.reply')}
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}

        {list.value.length < total.value && (
          <div class="blog-comments__more">
            <Button size="small" loading={loading.value} onClick={() => load(false)}>
              {t('blog.comment.loadMore')}
            </Button>
          </div>
        )}
      </div>
    );
  },
});

/**
 * WorkHeaderCard - 作品页头部卡（返回按钮 + 海报 + 标题/元信息/简介）
 *
 * 拆分自 index.tsx（纯移动不改逻辑）：展示子组件，作品数据经 props 注入，
 * 返回动作 emit("back") 上抛由页面处理。posterUrl/kindLabel/versionCount/validCount
 * 四个纯派生 computed 随区块迁移（仅本区块消费）。
 * 类名沿用页面 share-work__* 完整前缀（样式来自页面 index.scss，本组件不建 scss）。
 *
 * 2026-12-10 详情页信息补全：接口开始返回 genres/genreTags/originCountries/releaseDate/
 * runtime/spokenLanguages/collectionName（此前只有标题/年份/海报/评分），头部按信息重要性分三层：
 * ① 标题；② 一行基础档案（类型/年份/评分/版本/有效链接）；③ 分类 chips（视觉突出、可扫读），
 * 再一行副档案（上映/地区/片长/语言/系列）；简介最后。分类为空时该行整行不渲染，不留空行。
 */
import { computed, defineComponent, type PropType } from "vue";
import { Button, Icon } from "@pkg/ui";
import { tmdbImageUrl } from "@pkg/utils";
import { KIND_TAG_LABEL, LINK_STATUS } from "@/constants/share";
import { useI18n } from "vue-i18n";

/** 头部卡所需的最小结构（兼容 WorkVersions / ItemVersions / ItemVersionsAdmin 三口径并集） */
interface WorkHeaderData {
  title?: string | null;
  tmdbTitle?: string | null;
  overview?: string | null;
  year?: number | null;
  rating?: number | null;
  kind?: string;
  posterPath?: string | null;
  versions?: Array<{ linkStatus?: number }> | null;
  /** 2026-12-10 副信息（后端 pickWorkSideMeta 输出；旧接口无这些字段时全部按空处理） */
  genres?: string[] | null;
  genreTags?: string[] | null;
  originCountries?: string[] | null;
  releaseDate?: string | null;
  runtime?: number | null;
  spokenLanguages?: string[] | null;
  collectionName?: string | null;
}

/** 地区码 → 中文地区名（Intl 不可用时退回原始码，不阻断渲染） */
function regionName(code: string): string {
  try {
    return new (Intl as unknown as { DisplayNames: new (l: string[], o: { type: string }) => { of: (c: string) => string | undefined } }).DisplayNames(["zh-CN"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** 片长展示：>=60 分钟拆「X 小时 Y 分钟」；剧集的单集时长加「/集」语义由调用方决定 */
function runtimeText(minutes: number, t: (k: string, named?: Record<string, unknown>) => string): string {
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return m
      ? t("sharePublic.card.work.runtimeHourMin", { h, m })
      : t("sharePublic.card.work.runtimeHour", { h });
  }
  return t("sharePublic.card.work.runtimeMin", { m: minutes });
}

export default defineComponent({
  name: "WorkHeaderCard",
  props: {
    work: { type: Object as PropType<WorkHeaderData>, required: true },
  },
  emits: ["back"],
  setup(props, { emit }) {
    const { t } = useI18n();
    // 头部海报地址（作品接口无 TMDB 全量元数据，不强行套 MediaPosterCard）。
    // posterPath 是 TMDB 相对路径，必须经 tmdbImageUrl 走后端代理拼接（直拼相对路径会 404 裂图）
    const posterUrl = computed(() => tmdbImageUrl(props.work.posterPath) ?? "");

    // 作品类型文案（0926）：作品页此前无类型标识，游戏/影视/书籍无法分辨；
    // 复用管理端 KIND_TAG_LABEL 文案（movie/tv/game/book/...），legacy works 接口无 kind 时不渲染
    const kindLabel = computed(() => {
      const kind = (props.work as { kind?: string } | null)?.kind;
      return kind ? (KIND_TAG_LABEL[kind]?.label ?? null) : null;
    });

    const versionCount = computed(() => props.work.versions?.length ?? 0);
    const validCount = computed(
      () =>
        props.work.versions?.filter((v) => v.linkStatus === LINK_STATUS.VALID)
          .length ?? 0,
    );

    // 分类 chips：标准类目（后端已翻译归一）+ 次要标签（bangumi 标签等，弱化展示）
    const genres = computed(() => props.work.genres?.filter(Boolean) ?? []);
    const genreTags = computed(() =>
      (props.work.genreTags ?? []).filter((tag) => tag && !genres.value.includes(tag)).slice(0, 4),
    );

    // 副档案行：上映日期 / 地区 / 片长 / 语言 / 系列（逐项有值才渲染，避免出现空占位）
    const regions = computed(() =>
      (props.work.originCountries ?? []).filter(Boolean).map(regionName).slice(0, 3),
    );
    const runtimeLabel = computed(() => {
      const r = Number(props.work.runtime);
      if (!Number.isFinite(r) || r <= 0) return null;
      const text = runtimeText(r, t as any);
      const isTv = String((props.work as { kind?: string }).kind ?? "") === "tv";
      return isTv ? t("sharePublic.card.work.runtimePerEpisode", { v: text }) : text;
    });
    const languages = computed(() => (props.work.spokenLanguages ?? []).filter(Boolean).slice(0, 2));
    const releaseLabel = computed(() => {
      const d = props.work.releaseDate;
      if (!d) return null;
      // 只有年份（部分源只回年份）时不重复展示「XXXX 年 01 月 01 日」
      return /^\d{4}$/.test(d) ? t("sharePublic.card.work.yearN", { y: d }) : d;
    });
    const sideMeta = computed(() =>
      [releaseLabel.value, regions.value.length ? regions.value.join(" / ") : null, runtimeLabel.value, languages.value.length ? languages.value.join(" / ") : null]
        .filter(Boolean) as string[],
    );

    return () => (
      <header class="share-work__header">
        <Button class="share-work__back" onClick={() => emit("back")}>
          <Icon name="back" />
          {t("sharePublic.detail.backHome")}
        </Button>
        <div class="share-work__head-row">
          <aside class="share-work__poster">
            {posterUrl.value ? (
              <img
                src={posterUrl.value}
                alt={t("sharePublic.card.res.posterAlt", { title: props.work.title ?? props.work.tmdbTitle ?? t("sharePublic.card.work.workTag") })}
                loading="lazy"
              />
            ) : (
              <span class="share-work__poster-empty" aria-hidden="true">
                {t("sharePublic.card.list.noPoster")}
              </span>
            )}
          </aside>
          <div class="share-work__head-info">
            <h1 class="share-work__title">{props.work.title ?? props.work.tmdbTitle ?? t("sharePublic.card.work.unknownWork")}</h1>
            <p class="share-work__meta-row">
              {kindLabel.value && (
                <span class="share-work__kind-chip">{kindLabel.value}</span>
              )}
              {props.work.year ? <span>{t("sharePublic.card.work.yearN", { y: props.work.year })}</span> : null}
              {props.work.rating != null && (
                <span class="share-work__rating">{t("sharePublic.card.work.scoreN", { v: props.work.rating.toFixed(1) })}</span>
              )}
              <span>{t("sharePublic.card.work.versionN", { n: versionCount.value })}</span>
              <span>{t("sharePublic.card.work.validLinks", { n: validCount.value })}</span>
            </p>
            {/* 分类 chips：标准类目为主色实描边，次要标签弱化；两者都空则整行不渲染 */}
            {genres.value.length || genreTags.value.length ? (
              <p class="share-work__genres">
                {genres.value.map((g) => (
                  <span class="share-work__genre-chip" key={g}>{g}</span>
                ))}
                {genreTags.value.map((g) => (
                  <span class="share-work__genre-tag" key={g}>{g}</span>
                ))}
              </p>
            ) : null}
            {/* 副档案：上映 / 地区 / 片长 / 语言 + 系列归属（续集/合集场景可点去系列页由后续迭代接入） */}
            {sideMeta.value.length || props.work.collectionName ? (
              <p class="share-work__side-meta">
                {sideMeta.value.map((item) => (
                  <span key={item}>{item}</span>
                ))}
                {props.work.collectionName ? (
                  <span class="share-work__collection">{t("sharePublic.card.work.collectionN", { name: props.work.collectionName })}</span>
                ) : null}
              </p>
            ) : null}
            {/* 影片详情（0924）：TMDB 简介直接展示在头部 */}
            {props.work.overview && <p class="share-work__overview">{props.work.overview}</p>}
          </div>
        </div>
      </header>
    );
  },
});

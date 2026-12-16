/**
 * CastCrewSection - 作品详情页「演职员」区块（2026-12-10）
 *
 * 数据来源：后端作品详情接口的 credits（TMDB append_to_response=credits 采集，
 * 落 share_item/share_film 的 extraMeta 扩展位）；空数据时整块不渲染，不占版面。
 *
 * 信息层级（参考影视站惯例，兼顾首屏信息密度）：
 * ① 关键职员行（导演/编剧/制片…）——一行「岗位 + 人名」，读者最先关心；
 * ② 主演网格——头像 + 姓名 + 角色，默认折叠到首屏一行（移动端 4 列 / 桌面 8 列）；
 * ③ 「展开全部演职员」——完整演员网格 + 按部门分组的全部职员。
 * 头像是 TMDB profile_path，必须走 tmdbImageUrl（后端代理）拼接，直拼相对路径会 404 裂图；
 * 无头像时用姓名首字占位圆，避免网格出现空洞灰块。
 */
import { defineComponent, ref, type PropType } from "vue";
import { Button, Icon } from "@pkg/ui";
import { tmdbImageUrl } from "@pkg/utils";
import { useI18n } from "vue-i18n";
import { ExpandReveal } from "@/components";
import type { WorkCreditCast, WorkCredits } from "@/api/share";

/** 首屏折叠时展示的演员数（与网格列数对齐，恰好一行） */
const COLLAPSED_CAST_COUNT = 8;
/** 关键职员岗位的展示顺序与本地化 key（未列出的岗位归入展开后的完整职员表） */
const FEATURED_JOBS: Array<{ job: string[]; key: string }> = [
  { job: ["Director", "Creator"], key: "sharePublic.card.work.jobDirector" },
  { job: ["Writer", "Screenplay", "Story"], key: "sharePublic.card.work.jobWriter" },
  { job: ["Producer", "Executive Producer"], key: "sharePublic.card.work.jobProducer" },
  { job: ["Original Music Composer"], key: "sharePublic.card.work.jobMusic" }
];

/** 单个演员网格项（折叠首屏与展开区共用，保证两段网格样式一致） */
const CastItem = defineComponent({
  name: "CastCrewItem",
  props: {
    person: { type: Object as PropType<WorkCreditCast>, required: true },
  },
  setup(props) {
    return () => (
      <li class="share-work__cast-item">
        {tmdbImageUrl(props.person.profilePath, "w185") ? (
          <img
            class="share-work__cast-avatar"
            src={tmdbImageUrl(props.person.profilePath, "w185")!}
            alt={props.person.name}
            loading="lazy"
          />
        ) : (
          <span class="share-work__cast-avatar share-work__cast-avatar--empty" aria-hidden="true">
            {props.person.name.trim().slice(0, 1)}
          </span>
        )}
        <span class="share-work__cast-name">{props.person.name}</span>
        {props.person.character ? <span class="share-work__cast-role">{props.person.character}</span> : null}
      </li>
    );
  },
});

export default defineComponent({
  name: "CastCrewSection",
  props: {
    credits: { type: Object as PropType<WorkCredits | null>, default: null },
  },
  setup(props) {
    const { t } = useI18n();
    const expanded = ref(false);
    return () => {
      // 局部持有：JSX 条件里对 props.credits 的收窄不可靠（reactive props 属性访问），先取本地值
      const credits = props.credits;
      // 2026-12-13：空数据必须整块不渲染。之前只写了注释没做守卫，
      // 结果没有演职员的作品会渲染一张「共 0 位演职员 + 展开全部演职员」的空卡。
      if (!credits?.cast?.length && !credits?.crew?.length) return null;
      const hasMore = (credits?.cast?.length ?? 0) > COLLAPSED_CAST_COUNT || (credits?.crew?.length ?? 0) > 0;
      return (
      <section class="share-work__cast">
        <div class="share-work__cast-head">
          <h2 class="share-work__section-title">{t("sharePublic.card.work.castTitle")}</h2>
          <span class="share-work__cast-count">
            {t("sharePublic.card.work.castCount", { n: credits?.cast.length ?? 0 })}
          </span>
          {hasMore ? (
            <Button class="share-work__cast-toggle" size="small" onClick={() => (expanded.value = !expanded.value)}>
              {expanded.value ? t("sharePublic.card.work.castCollapse") : t("sharePublic.card.work.castExpand")}
              <Icon name={expanded.value ? "arrow-up" : "arrow-down"} />
            </Button>
          ) : null}
        </div>
        <div class="share-work__cast-body">
          {/* ① 关键职员行 */}
          {credits?.crew.length ? (
            <dl class="share-work__crew-rows">
              {FEATURED_JOBS.map((feat) => {
                const names = credits!.crew.filter((c) => feat.job.includes(c.job)).map((c) => c.name);
                const uniq = [...new Set(names)];
                return uniq.length ? (
                  <div class="share-work__crew-row">
                    <dt>{t(feat.key)}</dt>
                    <dd>{uniq.join(" / ")}</dd>
                  </div>
                ) : null;
              })}
            </dl>
          ) : null}
          {/* ② 主演网格（折叠态固定首屏一行，剩余演员放进可展开区续接） */}
          {credits?.cast.length ? (
            <ul class="share-work__cast-grid">
              {credits!.cast.slice(0, COLLAPSED_CAST_COUNT).map((person) => (
                <CastItem person={person} key={person.id || person.name} />
              ))}
            </ul>
          ) : null}
        </div>
        {/* ③ 展开区：剩余演员 + 按部门分组的完整职员表（高度过渡动画，收起时裁切） */}
        <ExpandReveal open={expanded.value} className="share-work__cast-more">
          {(credits?.cast?.length ?? 0) > COLLAPSED_CAST_COUNT ? (
            <ul class="share-work__cast-grid share-work__cast-grid--more">
              {credits!.cast.slice(COLLAPSED_CAST_COUNT).map((person) => (
                <CastItem person={person} key={person.id || person.name} />
              ))}
            </ul>
          ) : null}
          {credits?.crew.length ? (
            <div class="share-work__crew-groups">
              {crewGroups(credits).map((group) => (
                <div class="share-work__crew-group" key={group.department}>
                  <h3>{departmentLabel(group.department, t)}</h3>
                  <ul>
                    {group.members.map((m) => (
                      <li key={`${m.name}-${m.job}`}>
                        <span class="share-work__crew-job">{jobLabel(m.job, t)}</span>
                        {m.name}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          ) : null}
        </ExpandReveal>
      </section>
      );
    };
  },
});

/** 按部门聚合职员（Director 等关键岗位在组内以中文岗位名展示） */
function crewGroups(credits: WorkCredits) {
  const byDept = new Map<string, Array<{ name: string; job: string }>>();
  for (const c of credits.crew) {
    const dept = c.department || "Other";
    const arr = byDept.get(dept) ?? [];
    arr.push({ name: c.name, job: c.job });
    byDept.set(dept, arr);
  }
  return [...byDept.entries()].map(([department, members]) => ({ department, members }));
}

/** 部门名本地化（TMDB 部门是英文固定枚举，未知部门原样展示） */
function departmentLabel(dept: string, t: (k: string) => string) {
  const key = `sharePublic.card.work.dept${dept.replace(/[^a-zA-Z]/g, "")}`;
  const label = t(key);
  // vue-i18n 未命中时返回 key 本身
  return label.startsWith("sharePublic.") ? dept : label;
}

/** 岗位名本地化（同上，未知岗位原样展示） */
function jobLabel(job: string, t: (k: string) => string) {
  const key = `sharePublic.card.work.job${job.replace(/[^a-zA-Z]/g, "")}`;
  const label = t(key);
  return label.startsWith("sharePublic.") ? job : label;
}

/**
 * AI 答题记录 - 后台管理列表（2026-10-27）
 * 需求：.docs/10-27/AI个性人物分析出题答题功能需求.md
 * 遵循 skill: use-search-table-modal/SKILL.md（useSearchTable requestURL 范式）
 */
import { defineComponent, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Modal, Progress, Tag } from "@pkg/ui";
import { useSearchTable } from "@pkg/core";
import { formatDate } from "@pkg/core";
import {
  listAiQuiz,
  getAiQuizDetail,
  AI_QUIZ_STATUS_OPTIONS,
  AI_QUIZ_THEME_OPTIONS,
  AI_QUIZ_STATUS_LABEL,
  AI_QUIZ_THEME_LABEL,
  type AiQuizRecordDetail,
} from "@/api/aiQuiz";
import type { RouteMeta } from "@/router/routeMeta";
import "./index.scss";

export const routeMeta: RouteMeta = {
  title: "AI 答题记录",
  icon: "FileDoneOutlined",
  order: 60,
  requiresAuth: true,
  role: "admin",
  fillHeight: true,
};

const STATUS_FILTERS = AI_QUIZ_STATUS_OPTIONS.map((o) => ({ key: o.value, label: o.label }));
const THEME_FILTERS = AI_QUIZ_THEME_OPTIONS.map((o) => ({ key: o.value, label: o.label }));

/** AI 答题记录列表 + 详情弹窗（题目/答案/分析全文巡检） */
export default defineComponent({
  name: "AiQuizRecords",
  setup() {
    const { t, te } = useI18n();
    // 枚举值有后端 parity：key 命中走 t，未知值回退 api 原 label
    const dictT = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
    const detailOpen = ref(false);
    const detailLoading = ref(false);
    const detail = ref<AiQuizRecordDetail | null>(null);

    const openDetail = async (id: string) => {
      detailOpen.value = true;
      detailLoading.value = true;
      detail.value = null;
      // api 层已挂 reqToast：失败 toast + resolve(null)，此处只做流程退出
      const res = await getAiQuizDetail(id);
      if (!res?.isSuccess()) {
        detailOpen.value = false;
      } else {
        detail.value = res.getData() ?? null;
      }
      detailLoading.value = false;
    };

    const { Table } = useSearchTable({
      key: "ai-quiz-records",
      requestURL: "/api/ai-quiz/list",
      pageSizeOptions: [20, 50, 100],
      filter: {
        list: [
          {
            key: "theme",
            label: t("quiz.ui.theme"),
            type: "select",
            autoSearchOnChange: true,
            config: { options: AI_QUIZ_THEME_OPTIONS.map((o) => ({ ...o, label: t("quiz.theme." + o.value + ".name") })), placeholder: t("quiz.ui.allThemes") },
          },
          {
            key: "status",
            label: t("quiz.ui.status"),
            type: "select",
            autoSearchOnChange: true,
            config: { options: AI_QUIZ_STATUS_OPTIONS.map((o) => ({ ...o, label: t("quiz.status." + o.value) })), placeholder: t("quiz.ui.allStatuses") },
          },
        ],
      },
      onInterceptRequest: (params) => ({
        current: params.current,
        size: params.size,
        theme: params.theme || undefined,
        status: params.status || undefined,
      }),
      table: () => ({
        tableLayout: "fixed",
        columns: [
          {
            dataIndex: "createdAt",
            title: t("quiz.col.time"),
            width: 170,
            customRender: ({ text }: any) => (text ? formatDate(text as string, "YYYY-MM-DD HH:mm:ss") : "-"),
          },
          {
            dataIndex: "theme",
            title: t("quiz.ui.theme"),
            width: 120,
            filters: THEME_FILTERS.map((o) => ({ text: t("quiz.theme." + o.key + ".name"), value: o.key })),
            filterMultiple: false,
            customRender: ({ text }: any) => dictT("quiz.theme." + (text as string) + ".name", AI_QUIZ_THEME_LABEL[text as string] || (text as string) || "-"),
          },
          {
            dataIndex: "nickname",
            title: t("quiz.col.nickname"),
            width: 120,
            ellipsis: true,
            customRender: ({ text }: any) => (text as string) || "-",
          },
          {
            dataIndex: "status",
            title: t("quiz.ui.status"),
            width: 100,
            filters: STATUS_FILTERS.map((o) => ({ text: t("quiz.status." + o.key), value: o.key })),
            filterMultiple: false,
            customRender: ({ text }: any) => {
              const conf = AI_QUIZ_STATUS_LABEL[text as string];
              return conf ? (
                <Tag color={conf.color} size="small">
                  {dictT("quiz.status." + (text as string), conf.label)}
                </Tag>
              ) : (
                (text as string) || "-"
              );
            },
          },
          { dataIndex: "questionCount", title: t("quiz.col.questionCount"), width: 70 },
          {
            dataIndex: "durationMs",
            title: t("quiz.col.duration"),
            width: 90,
            customRender: ({ text }: any) =>
              text ? `${Math.round((text as number) / 1000)}s` : "-",
          },
          {
            dataIndex: "operation",
            title: t("quiz.col.operation"),
            width: 80,
            customRender: ({ record }: any) => (
              <a
                class="ai-quiz-records__link"
                onClick={() => void openDetail(record.id as string)}
              >
                {t("quiz.ui.detail")}
              </a>
            ),
          },
        ],
      }),
    });

    const closeDetail = () => {
      detailOpen.value = false;
    };

    return () => (
      <div class="ai-quiz-records">
        <Table />
        <Modal
          open={detailOpen.value}
          title={detail.value ? t("quiz.ui.detailTitleWithTheme", { theme: dictT("quiz.theme." + detail.value.theme + ".name", AI_QUIZ_THEME_LABEL[detail.value.theme] || detail.value.theme) }) : t("quiz.ui.detailTitle")}
          width={720}
          footer={null}
          onCancel={closeDetail}
        >
          {detailLoading.value ? (
            <div class="ai-quiz-records__loading">{t("quiz.ui.loading")}</div>
          ) : detail.value ? (
            <div class="ai-quiz-records__detail">
              <p class="ai-quiz-records__meta">
                {detail.value.nickname || t("quiz.ui.anonymous")} · {detail.value.status} ·{" "}
                {detail.value.durationMs ? t("quiz.ui.durationValue", { seconds: Math.round(detail.value.durationMs / 1000) }) : t("quiz.ui.notAnalyzed")}
              </p>
              {(detail.value.questionsJson ?? []).map((q) => {
                const ans = (detail.value?.answersJson ?? []).find((a) => a.index === q.index);
                return (
                  <div key={q.index} class="ai-quiz-records__qa">
                    <p class="ai-quiz-records__question">
                      {q.index + 1}. {q.question}
                    </p>
                    <p class="ai-quiz-records__answer">
                      {ans ? t("quiz.ui.answerValue", { key: String.fromCharCode(65 + ans.choice), text: ans.text }) : t("quiz.ui.notAnswered")}
                    </p>
                  </div>
                );
              })}
              {detail.value.analysis && (
                <div class="ai-quiz-records__analysis">
                  <p class="ai-quiz-records__analysis-title">{detail.value.analysis.title}</p>
                  {detail.value.analysis.dimensions.map((d) => (
                    <div key={d.name} class="ai-quiz-records__dim">
                      <div class="ai-quiz-records__dim-head">
                        <span>{d.name}</span>
                        <span>{d.score}</span>
                      </div>
                      <Progress percent={d.score} size="small" showInfo={false} />
                      <p class="ai-quiz-records__comment">{d.comment}</p>
                    </div>
                  ))}
                  <p class="ai-quiz-records__summary">{detail.value.analysis.summary}</p>
                </div>
              )}
            </div>
          ) : (
            <div class="ai-quiz-records__loading">{t("quiz.ui.noData")}</div>
          )}
        </Modal>
      </div>
    );
  },
});

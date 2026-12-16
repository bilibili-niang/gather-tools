/**
 * AI 答题记录 API（2026-10-27，后台 admin 专用）
 * 匿名侧（2026-10-27 迁入）：quiz 工具页原用裸 fetch 相对路径，生产落入 Vercel
 * rewrite → proxy function 链路，机房 IP 出站被 Cloudflare 边缘 403 拦截；
 * 统一改走 request 封装（VITE_APP_BASE_API 浏览器直连后端，noToken 剥鉴权头）
 */
import request from "./request";
import { bridgeT, reqResolve } from "@pkg/utils";

export interface AiQuizRecordRow {
  id: string;
  theme: string;
  nickname: string | null;
  status: string;
  questionCount: number;
  llmProvider: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AiQuizRecordDetail extends AiQuizRecordRow {
  questionsJson: Array<{ index: number; question: string; options: string[] }> | null;
  answersJson: Array<{ index: number; choice: number; text: string }> | null;
  analysis: {
    title: string;
    dimensions: Array<{ name: string; score: number; comment: string }>;
    summary: string;
  } | null;
}

/** 答题记录分页列表（主题/状态筛选） */
export const listAiQuiz = (params: {
  current?: number;
  size?: number;
  theme?: string;
  status?: string;
}) =>
  reqResolve<{ records: AiQuizRecordRow[]; total: number; current: number; size: number }>(
    request({
      url: "/api/ai-quiz/list",
      method: "get",
      params,
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.recordListFail', "获取答题记录列表失败") });

/** 记录完整详情（题目/答案/分析全文） */
export const getAiQuizDetail = (id: string) =>
  reqResolve<AiQuizRecordDetail>(
    request({
      url: `/api/ai-quiz/detail/${id}`,
      method: "get",
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.recordDetailFail', "获取答题记录详情失败") });

export const AI_QUIZ_STATUS_OPTIONS = [
  { value: "questioning", label: "答题中" },
  { value: "answered", label: "待分析" },
  { value: "analyzed", label: "已分析" },
  { value: "failed", label: "分析失败" },
];

/** 测试主题单一来源（quiz 工具页主题卡片 / 记录列表筛选 / label 映射均由此派生，新增主题只改这里） */
export const AI_QUIZ_THEMES = [
  { key: "persona", name: "性格分析", description: "10 道情境选择题，剖析你的性格底色与行为模式" },
  { key: "character", name: "人物人格分析", description: "「你会怎么做」情境题，测出你最像哪一类人格原型" },
  { key: "love", name: "恋爱人格", description: "10 道恋爱情境题，解析你在亲密关系中的相处风格" },
];

export const AI_QUIZ_THEME_OPTIONS = AI_QUIZ_THEMES.map((t) => ({ value: t.key, label: t.name }));

export const AI_QUIZ_STATUS_LABEL: Record<string, { label: string; color: string }> = {
  questioning: { label: "答题中", color: "processing" },
  answered: { label: "待分析", color: "warning" },
  analyzed: { label: "已分析", color: "success" },
  failed: { label: "分析失败", color: "error" },
};

export const AI_QUIZ_THEME_LABEL: Record<string, string> = Object.fromEntries(
  AI_QUIZ_THEMES.map((t) => [t.key, t.name]),
);

// ==================== 匿名侧（quiz 工具页，x-quiz-token 归属凭证） ====================

/** 匿名会话请求配置：noToken 剥 JWT 头，x-quiz-token 为会话归属凭证 */
const quizAuth = (ownerToken?: string) => ({
  noToken: true as const,
  headers: { "x-quiz-token": ownerToken || "" },
});

export interface AiQuizStartResult {
  id: string;
  ownerToken: string;
  theme: string;
  themeName?: string;
  /** 整卷题目（2026-10-28 设计变更：start 同步一次生成全部 10 道选择题） */
  questions: Array<{ index: number; question: string; options: string[] }>;
}

export interface AiQuizAnalysis {
  title: string;
  dimensions: Array<{ name: string; score: number; comment: string }>;
  summary: string;
}

export interface AiQuizSessionDetail {
  questionCount: number;
  questions?: Array<{ index: number; question: string; options: string[] }>;
  answers?: Array<{ index: number; choice: number }>;
  analysis: AiQuizAnalysis | null;
}

/** 创建答题会话（匿名，IP 限频；同步整卷生成 10 题，耗时约 30s） */
export const startAiQuiz = (data: { theme: string; nickname?: string }) =>
  reqResolve<AiQuizStartResult>(
    request({
      url: "/api/ai-quiz/start",
      method: "post",
      data,
      timeout: 120000,
      ...quizAuth(),
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.sessionCreateFail', "创建答题会话失败") });

/** 批量提交整卷答案（一次性全部作答） */
export const answerAllAiQuiz = (
  id: string,
  ownerToken: string,
  answers: Array<{ index: number; choice: number }>
) =>
  reqResolve<{ finished: boolean }>(
    request({
      url: `/api/ai-quiz/${id}/answers`,
      method: "post",
      data: { answers },
      ...quizAuth(ownerToken),
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.answerSubmitFail', "提交答案失败") });

/** 触发 AI 分析（需答完；LLM 耗时 5~20s） */
export const analyzeAiQuiz = (id: string, ownerToken: string) =>
  reqResolve<AiQuizAnalysis>(
    request({
      url: `/api/ai-quiz/${id}/analyze`,
      method: "post",
      timeout: 180000,
      ...quizAuth(ownerToken),
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.analysisFail', "AI 分析失败，请稍后重试") });

/** 会话详情（刷新恢复；需 x-quiz-token 归属校验） */
export const getAiQuizSession = (id: string, ownerToken: string) =>
  reqResolve<AiQuizSessionDetail>(
    request({
      url: `/api/ai-quiz/${id}`,
      method: "get",
      ...quizAuth(ownerToken),
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiQuiz.sessionFail', "获取答题会话失败") });

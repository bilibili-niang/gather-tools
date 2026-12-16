import { defineComponent, ref, onMounted, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { bridgeT } from "@pkg/utils";
import { Button, Input, Progress } from '@pkg/ui'
import type { ResponseChain } from '@pkg/utils'
import type { RouteMeta } from '@/router/routeMeta'
import {
  startAiQuiz,
  answerAllAiQuiz,
  analyzeAiQuiz,
  getAiQuizSession,
  AI_QUIZ_THEMES,
  type AiQuizAnalysis,
  type AiQuizStartResult
} from '@/api/aiQuiz'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: 'AI 个性分析',
  description: 'AI 逐题出题的性格/人格/恋爱分析测试，答完即得专属分析报告。',
  keywords: ['ai', '测试', '性格', '人格', '恋爱', '分析', 'mbti'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

// ==================== 类型与常量 ====================

interface QuizQuestion {
  index: number
  question: string
  options: string[]
}

interface QuizDimension {
  name: string
  score: number
  comment: string
}

interface QuizAnalysis {
  title: string
  dimensions: QuizDimension[]
  summary: string
}

interface QuizSession {
  id: string
  ownerToken: string
  theme: string
  themeName: string
  nickname: string
}

// 主题定义收敛为 @/api/aiQuiz 的 AI_QUIZ_THEMES 单一来源（与后台记录列表筛选同源，新增主题只改那里）

const STORAGE_KEY = 'ai-persona-quiz-session'
const QUESTION_COUNT = 10

/** ResponseChain 解包：失败（null 或 isSuccess()=false）返回 null——错误提示已由 api 层 reqToast 统一弹出；
 * 成功返回 data（可能为 null，调用方按契约判空） */
const unwrap = <T,>(res: ResponseChain<T> | null | undefined): T | null =>
  res?.isSuccess() ? res.getData() : null

/**
 * AI 个性分析（/quiz，首页 header「ai性格分析」入口；2026-10-27）
 * 选主题 → AI 逐题出题（出一条展示一条）→ 答题 → 提交分析。
 * 会话与答案持久化 localStorage，刷新后凭 id+ownerToken 恢复。
 */
export default defineComponent({
  name: 'QuizPersona',
  setup() {
    const { t } = useI18n()
    // 阶段：pick 选主题 / questioning 整卷作答 / analyzing 分析中 / result 结果
    const phase = ref<'pick' | 'questioning' | 'analyzing' | 'result'>('pick')
    const session = ref<QuizSession | null>(null)
    const nickname = ref('')
    const questions = ref<QuizQuestion[]>([])
    const answers = ref<Record<number, number>>({})
    const submitting = ref(false)
    const analysis = ref<AiQuizAnalysis | null>(null)
    const resumeBanner = ref(false)

    // —— 会话持久化（兼容性：localStorage 不可用时静默降级为不恢复） ——
    const persist = () => {
      try {
        if (!session.value) {
          localStorage.removeItem(STORAGE_KEY)
          return
        }
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ session: session.value, questions: questions.value, answers: answers.value })
        )
      } catch {
        /* 隐身模式/配额满：降级不持久化 */
      }
    }

    const restore = async () => {
      let saved: any = null
      try {
        saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
      } catch {
        return
      }
      if (!saved?.session?.id || !saved.session.ownerToken) return
      const detail = unwrap(await getAiQuizSession(saved.session.id, saved.session.ownerToken))
      if (!detail) {
        // 会话失效/凭证无效（失败 toast 已由 api 层统一提示）：清掉本地残留
        localStorage.removeItem(STORAGE_KEY)
        return
      }
      session.value = saved.session
      questions.value = detail.questions ?? []
      // 旧协议会话（逐题模式时代只出了部分题）无法在新整卷模式作答：清本地引导重开（契约切换，2026-10-28）
      if ((detail.questions ?? []).length < detail.questionCount && !(detail.analysis)) {
        localStorage.removeItem(STORAGE_KEY)
        questions.value = []
        session.value = null
        return
      }
      const answerMap: Record<number, number> = {}
      for (const a of detail.answers ?? []) answerMap[a.index] = a.choice
      answers.value = answerMap
      if (detail.analysis) {
        analysis.value = detail.analysis
        phase.value = 'result'
      } else if ((detail.answers ?? []).length >= detail.questionCount) {
        phase.value = 'analyzing'
        void runAnalyze()
      } else {
        phase.value = 'questioning'
        resumeBanner.value = true
      }
    }
    onMounted(() => void restore())

    // —— 主题选择（start 同步整卷生成，LLM 约 30s） ——
    const startQuiz = async (themeKey: string, themeName: string) => {
      phase.value = 'analyzing' // 复用分析中态做出题 loading
      const data = unwrap<AiQuizStartResult>(
        await startAiQuiz({ theme: themeKey, nickname: nickname.value.trim() || undefined })
      )
      // 失败 toast 已由 api 层统一提示：退回选题态即可
      if (!data) {
        phase.value = 'pick'
        return
      }
      session.value = {
        id: data.id,
        ownerToken: data.ownerToken,
        theme: data.theme,
        themeName: data.themeName ?? themeName,
        nickname: nickname.value.trim()
      }
      questions.value = data.questions
      answers.value = {}
      analysis.value = null
      resumeBanner.value = false
      phase.value = 'questioning'
      persist()
    }

    // —— 整卷选择（每题单选，勾选即记） ——
    const choose = (index: number, choice: number) => {
      answers.value = { ...answers.value, [index]: choice }
      persist()
    }

    // —— 批量提交 + 分析 ——
    const submitAll = async () => {
      if (!session.value || submitting.value) return
      submitting.value = true
      phase.value = 'analyzing'
      persist()
      const payload = questions.value.map((q) => ({
        index: q.index,
        choice: answers.value[q.index] ?? 0
      }))
      const result = unwrap(await answerAllAiQuiz(session.value.id, session.value.ownerToken, payload))
      // 失败 toast 已由 api 层统一提示：退回作答态可重新提交
      if (!result) {
        phase.value = 'questioning'
        submitting.value = false
        return
      }
      void runAnalyze()
    }

    // —— 分析 ——
    const runAnalyze = async () => {
      if (!session.value) return
      const data = unwrap<AiQuizAnalysis>(
        await analyzeAiQuiz(session.value.id, session.value.ownerToken)
      )
      // 分析失败（toast 已由 api 层统一提示）保留答案可重试：停留 analyzing 态给重试按钮
      if (!data) return
      analysis.value = data
      phase.value = 'result'
      persist()
    }

    const retryAnalyze = () => {
      if (phase.value !== 'analyzing') phase.value = 'analyzing'
      void runAnalyze()
    }

    const restart = () => {
      session.value = null
      questions.value = []
      answers.value = {}
      analysis.value = null
      phase.value = 'pick'
      persist()
    }

    const answeredCount = computed(() => Object.keys(answers.value).length)
    const allAnswered = computed(() => answeredCount.value >= QUESTION_COUNT)

    return () => (
      <ToolPageShell
        title={t("quiz.ui.appTitle")}
        description={t("quiz.ui.appDesc")}
        backTo="/"
        backLabel={t("quiz.ui.home")}
      >
        {/* —— 阶段一：选择主题 —— */}
        {phase.value === 'pick' && (
          <div class="tool-plain__panel">
            <Input
              value={nickname.value}
              placeholder={t("quiz.ui.nicknamePlaceholder")}
              maxlength={32}
              onChange={(e: { target: { value: string } }) => (nickname.value = e.target.value)}
            />
            <div class="tool-plain__divider" />
            <div class="quiz-pick__grid">
              {AI_QUIZ_THEMES.map((theme) => (
                <button key={theme.key} class="quiz-pick__card" onClick={() => void startQuiz(theme.key, theme.name)}>
                  <span class="quiz-pick__card-name">{t('quiz.theme.' + theme.key + '.name')}</span>
                  <span class="quiz-pick__card-desc">{t('quiz.theme.' + theme.key + '.description')}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* —— 阶段二：整卷作答（10 道选择题一次呈现，逐题单选，全部答完提交） —— */}
        {phase.value === 'questioning' && (
          <div class="tool-plain__panel">
            {resumeBanner.value && (
              <div class="ai-quiz-hint" role="status">{bridgeT("sharePublic.card.quiz.restored")}</div>
            )}
            <Progress
              percent={Math.round((answeredCount.value / QUESTION_COUNT) * 100)}
              size="small"
              format={() => `${answeredCount.value}/${QUESTION_COUNT}`}
            />
            <div class="tool-plain__divider" />
            <div class="quiz-paper">
              {questions.value.map((q, qi) => (
                <div key={q.index} class="quiz-paper__item">
                  <p class="quiz-result__question">{qi + 1}. {q.question}</p>
                  <div class="quiz-answer__options">
                    {q.options.map((opt, i) => (
                      <button
                        key={i}
                        class={['quiz-answer__option', answers.value[q.index] === i ? 'quiz-answer__option--active' : '']}
                        onClick={() => choose(q.index, i)}
                      >
                        <span class="quiz-answer__option-key">{String.fromCharCode(65 + i)}</span>
                        <span>{opt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div class="tool-plain__divider" />
            <Button
              type="primary"
              block
              disabled={!allAnswered.value}
              loading={submitting.value}
              onClick={() => void submitAll()}
            >
              {allAnswered.value
                ? t('quiz.ui.submitAnalysis')
                : t('quiz.ui.remainingQuestions', { count: QUESTION_COUNT - answeredCount.value })}
            </Button>
          </div>
        )}

        {/* —— 阶段三：生成中（出题 loading / 分析 loading，含失败重试） —— */}
        {phase.value === 'analyzing' && (
          <div class="tool-plain__panel">
            <div class="ai-quiz-hint" role="status">{bridgeT("sharePublic.card.quiz.analyzing")}</div>
            {!analysis.value && allAnswered.value && (
              <Button size="small" onClick={retryAnalyze}>{bridgeT("sharePublic.card.quiz.reanalyze")}</Button>
            )}
          </div>
        )}

        {/* —— 阶段四：结果 —— */}
        {phase.value === 'result' && analysis.value && session.value && (
          <div class="tool-plain__panel">
            <h3 class="quiz-result__title">{analysis.value.title}</h3>
            <p class="quiz-result__theme">{bridgeT("sharePublic.card.quiz.theme", { name: session.value.themeName })}{session.value.nickname ? ` · ${session.value.nickname}` : ''}</p>
            <div class="tool-plain__divider" />
            {analysis.value.dimensions.map((d) => (
              <div key={d.name} class="quiz-result__dim">
                <div class="quiz-result__dim-head">
                  <span class="quiz-result__dim-name">{d.name}</span>
                  <span class="quiz-result__dim-score">{d.score}</span>
                </div>
                <Progress percent={d.score} size="small" showInfo={false} />
                <p class="quiz-result__comment">{d.comment}</p>
              </div>
            ))}
            <div class="tool-plain__divider" />
            <p class="quiz-result__summary">{analysis.value.summary}</p>
            <div class="tool-plain__divider" />
            <Button size="small" onClick={restart}>{bridgeT("sharePublic.card.quiz.again")}</Button>
          </div>
        )}
      </ToolPageShell>
    )
  }
})

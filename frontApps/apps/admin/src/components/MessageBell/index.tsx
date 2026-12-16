/**
 * MessageBell - 消息盒子铃铛（0925）
 *
 * 后台顶栏常驻入口：铃铛 + 未读角标；点击弹出消息面板（任务开始/结束回执）。
 * 面板为手写下拉（不套 antd Drawer/Popover）：消息面板强主题相关，
 * 裸透传组件不随主题色联动（AGENTS §7.1），自绘全量走 --ice-color-* 变量。
 *
 * 数据在 useMessageStore（全局常驻 + WS 实时增补），组件只做渲染与交互；
 * onMounted 调 store.init()（WS 常驻订阅 + 未读数，已订阅则幂等跳过）。
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { formatDate } from "@pkg/core";
import { CollapseCard, Spin } from "@pkg/ui";
import { useMessageStore } from "@/store/message";
import { fetchTaskLog, MESSAGE_TYPE_LABELS, type TaskLogData, type TaskLogLine, type UserMessageItem } from "@/api/message";
import { getWorkflowRunDetail, type WorkflowRunDetail } from "@/api/workflow";
import { PLATFORM_LABELS } from "@/constants/share";
import { STEP_STATUS_META } from "@/constants/workflow";
import { parseLogLine } from "@/utils/messageParser";
import "./index.scss";

/** 工作流通知的 jobId 前缀（notify 节点写入，明细 = 运行步骤结果而非 app_log） */
const WF_RUN_PREFIX = "wf-run:";

/** 同天 HH:mm；同年 MM-DD HH:mm；跨年 YYYY-MM-DD（拼接统一走 @pkg/core formatDate） */
const formatMessageTime = (value: string | null): string => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return formatDate(date, "HH:mm");
  const sameYear = date.getFullYear() === now.getFullYear();
  return sameYear
    ? formatDate(date, "MM-DD HH:mm")
    : formatDate(date, "YYYY-MM-DD HH:mm");
};

export default defineComponent({
  name: "MessageBell",
  setup() {
    const { t } = useI18n();
    const store = useMessageStore();
    const open = ref(false);
    const rootRef = ref<HTMLElement | null>(null);

    onMounted(() => {
      store.init();
      // 点击面板外关闭（含触发按钮自身，避免 toggle 与 outside 冲突）
      document.addEventListener("click", handleOutside);
    });
    onBeforeUnmount(() => {
      document.removeEventListener("click", handleOutside);
    });

    const handleOutside = (e: MouseEvent) => {
      if (!open.value) return;
      if (rootRef.value?.contains(e.target as Node)) return;
      open.value = false;
    };

    const toggle = () => {
      open.value = !open.value;
      if (open.value) void store.fetchList();
    };

    const hasMore = computed(() => store.records.length < store.total);
    const badgeLabel = computed(() => (store.unread > 99 ? "99+" : String(store.unread)));
    const anyRead = computed(() => store.records.some((r) => r.status === 1));

    // —— 任务明细展开（0930）：点击带 jobId 的消息展开 app_log 执行明细（懒加载 + 按 jobId 缓存）。
    // expanded 记录展开中的消息 id；同一任务「开始/完成」两条消息共用 jobId，明细一致
    const expandedId = ref<string | null>(null);
    // 普通任务明细缓存（判别联合）：数据体只挂在 lines 态上，loading/empty 是纯状态——
    // 渲染端窄化后直接取 data，不再依赖「wf 分支提前 return」的调用顺序巧合
    type TaskLogEntry = { kind: "loading" } | { kind: "empty" } | { kind: "lines"; data: TaskLogData };
    const logCache = reactive<Record<string, TaskLogEntry>>({});
    // 工作流运行详情缓存（jobId = wf-run:<runId>；undefined=未加载，null=已加载但无数据）
    const wfRunCache = reactive<Record<string, WorkflowRunDetail | null | undefined>>({});

    const loadTaskLog = async (jobId: string) => {
      // 工作流通知（wf-run: 前缀）：明细 = 运行步骤结果（wfRunCache），状态不复用 logCache
      if (jobId.startsWith(WF_RUN_PREFIX)) {
        if (wfRunCache[jobId] !== undefined) return; // undefined=未加载；失败置 null 后不再重复请求
        // 失败 toast 已由 api 层统一提示，这里置 null 记忆失败态
        const res = await getWorkflowRunDetail(Number(jobId.slice(WF_RUN_PREFIX.length)));
        wfRunCache[jobId] = res?.isSuccess() ? res.getData() : null;
        return;
      }
      if (logCache[jobId]) return;
      logCache[jobId] = { kind: "loading" };
      // 失败 toast 已由 api 层统一提示，这里落 empty 态
      const res = await fetchTaskLog(jobId);
      const data = res?.isSuccess() ? res.getData() : null;
      logCache[jobId] = data && data.lines.length > 0 ? { kind: "lines", data } : { kind: "empty" };
    };

    const onItemClick = (record: UserMessageItem) => {
      if (record.status === 0) void store.markRead([record.id]);
      if (!record.jobId) return;
      if (expandedId.value === record.id) {
        expandedId.value = null;
        return;
      }
      expandedId.value = record.id;
      void loadTaskLog(record.jobId);
    };

    // —— 明细行结构化（0930 用户反馈：裸 id/jobId 可读性差）：
    //    解析器在 @/utils/messageParser（纯函数可单测），协议正则常量集中在该文件 ——
    const renderLogLine = (line: TaskLogLine, titles: Record<string, { title: string; platform: string }>) => {
      const parsed = parseLogLine(line.message);
      const time = <span class="message-bell__log-time">{formatMessageTime(line.createdAt)}</span>;
      if (parsed.kind === "start" || parsed.kind === "finish") {
        return (
          <div key={line.id} class="message-bell__log-line">
            {time}
            <div class="message-bell__log-main">
              <div class="message-bell__log-head">
                <span class={`message-bell__log-step ${parsed.kind === "finish" ? "message-bell__log-step--finish" : ""}`}>
                  {t(parsed.kind === "start" ? "common.msg.start" : "common.msg.finish")}
                </span>
                <span class="message-bell__log-text">{parsed.text}</span>
              </div>
            </div>
          </div>
        );
      }
      if (parsed.kind === "item") {
        const meta = parsed.id ? titles[parsed.id] : undefined;
        const mainText = meta?.title || (parsed.id ? t("common.msg.resource", { id: parsed.id.slice(0, 8) }) : "");
        const platformLabel = parsed.platform ? PLATFORM_LABELS[parsed.platform] ?? parsed.platform : "";
        return (
          <div key={line.id} class="message-bell__log-line message-bell__log-line--item">
            {time}
            <div class="message-bell__log-main">
              <div class="message-bell__log-head">
                <span class="message-bell__log-no">{t("common.msg.itemNo", { no: parsed.no })}</span>
                {mainText && <span class="message-bell__log-title" title={mainText}>{mainText}</span>}
              </div>
              {(platformLabel || parsed.updated !== undefined || (parsed.fileCount && parsed.fileCount !== "-" && parsed.fileCount !== "null")) && (
                <div class="message-bell__log-meta">
                  {platformLabel && <span class="message-bell__log-chip">{platformLabel}</span>}
                  {parsed.updated !== undefined && (
                    <span class={parsed.updated ? "message-bell__log-chip message-bell__log-chip--ok" : "message-bell__log-chip"}>
                      {t(parsed.updated ? "common.msg.treeBuilt" : "common.msg.treeUnchanged")}
                    </span>
                  )}
                  {parsed.fileCount && parsed.fileCount !== "-" && parsed.fileCount !== "null" && (
                    <span class="message-bell__log-chip">{t("common.msg.fileCount", { n: parsed.fileCount })}</span>
                  )}
                </div>
              )}
              {(parsed.reason && parsed.reason !== "-" || parsed.text) && (
                <div class="message-bell__log-extra">
                  {[parsed.reason && parsed.reason !== "-" ? parsed.reason : "", parsed.text].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>
          </div>
        );
      }
      return (
        <div key={line.id} class="message-bell__log-line">
          {time}
          <span class="message-bell__log-text">{parsed.text}</span>
        </div>
      );
    };

    const renderTaskLog = (record: UserMessageItem) => {
      // 渲染只看懒加载缓存（不随 expandedId 即时清空）：收起时 CollapseCard 的
      // 0fr 折叠动画需要内容在场才能呈现「收拢」，可见性由面板高度裁剪负责
      if (!record.jobId) return null;
      // 工作流通知：明细 = 各步骤「名称 / 状态 / 耗时」
      if (record.jobId.startsWith(WF_RUN_PREFIX)) {
        const runDetail = wfRunCache[record.jobId];
        // 加载中 wfRunCache[jobId] 为 undefined、失败/空数据为 null：两者都走 Spin（与原行为一致）
        if (!runDetail) {
          return (
            <div class="message-bell__log">
              <div class="message-bell__log-loading"><Spin /></div>
            </div>
          );
        }
        const steps = runDetail.steps || [];
        if (!steps.length) {
          return (
            <div class="message-bell__log">
              <div class="message-bell__log-empty">{t("common.msg.noSteps")}</div>
            </div>
          );
        }
        return (
          <div class="message-bell__log">
            <div class="message-bell__log-lines">
              {steps.map(s => {
                const meta = STEP_STATUS_META[s.status] || { label: s.status, color: "default" };
                return (
                  <div key={s.id} class="message-bell__log-line">
                    <span class="message-bell__log-time">{s.durationMs != null ? (s.durationMs < 1000 ? `${s.durationMs}ms` : `${(s.durationMs / 1000).toFixed(1)}s`) : "-"}</span>
                    <div class="message-bell__log-main">
                      <div class="message-bell__log-head">
                        <span class="message-bell__log-text">{s.nodeName || s.nodeId}</span>
                        <span class={["message-bell__log-text", s.status === "error" ? "message-bell__log-text--error" : s.status === "skipped" ? "message-bell__log-text--skipped" : ""]}>
                          {meta.label}
                        </span>
                      </div>
                      {s.error && <div class="message-bell__log-text">{s.error}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      }
      const entry = logCache[record.jobId];
      if (!entry) return null;
      if (entry.kind === "loading") {
        return (
          <div class="message-bell__log">
            <div class="message-bell__log-loading">
              <Spin />
            </div>
          </div>
        );
      }
      if (entry.kind === "empty") {
        return (
          <div class="message-bell__log">
            <div class="message-bell__log-empty">{t("common.msg.noLogDetail")}</div>
          </div>
        );
      }
      // entry.kind === "lines"：判别联合窄化后数据体必在（titles 是后端必填契约，不做空对象兜底）
      const { data } = entry;
      return (
        <div class="message-bell__log">
          <div class="message-bell__log-lines">
            {data.lines.map((line) => renderLogLine(line, data.titles))}
          </div>
        </div>
      );
    };

    const renderItem = (record: UserMessageItem) => (
      <CollapseCard
        key={record.id}
        class="message-bell__item-wrap"
        expanded={expandedId.value === record.id}
        onToggle={() => onItemClick(record)}
      >
        {{
          default: () => (
            <button
              type="button"
              class={[
                "message-bell__item",
                `message-bell__item--${record.level || "info"}`,
                { "message-bell__item--unread": record.status === 0 },
              ]}
            >
              <span class="message-bell__item-stripe" aria-hidden="true" />
              <span class="message-bell__item-body">
                <span class="message-bell__item-title">
                  {record.status === 0 && <span class="message-bell__item-dot" aria-hidden="true" />}
                  {record.title}
                </span>
                {record.content && <span class="message-bell__item-content">{record.content}</span>}
                <span class="message-bell__item-meta">
                  <span class="message-bell__item-type">{MESSAGE_TYPE_LABELS[record.type] ?? record.type}</span>
                  <span class="message-bell__item-time">{formatMessageTime(record.createdAt)}</span>
                  {record.jobId && (
                    <span class="message-bell__item-toggle">{expandedId.value === record.id ? t("common.msg.collapseDetail") : t("common.msg.expandDetail")}</span>
                  )}
                </span>
              </span>
            </button>
          ),
          expand: () => renderTaskLog(record),
        }}
      </CollapseCard>
    );

    const renderPanel = () => (
      <div class="message-bell__panel" role="dialog" aria-label={t("common.msg.title")}>
        <div class="message-bell__panel-header">
          <span class="message-bell__panel-title">
            {t("common.msg.title")}
            {store.unread > 0 && <span class="message-bell__panel-count">{t("common.msg.unread", { n: store.unread })}</span>}
          </span>
          <span class="message-bell__panel-actions">
            {store.unread > 0 && (
              <button type="button" class="message-bell__action" onClick={() => void store.markAllRead()}>
                {t("common.msg.markAllRead")}
              </button>
            )}
            {anyRead.value && (
              <button type="button" class="message-bell__action" onClick={() => void store.clearRead()}>
                {t("common.msg.clearRead")}
              </button>
            )}
          </span>
        </div>
        <div class="message-bell__panel-list">
          {store.loading && !store.loaded ? (
            <div class="message-bell__panel-loading">
              <Spin />
            </div>
          ) : store.records.length === 0 ? (
            <div class="message-bell__panel-empty">{t("common.msg.empty")}</div>
          ) : (
            store.records.map(renderItem)
          )}
        </div>
        {store.records.length > 0 && (
          <div class="message-bell__panel-footer">
            {hasMore.value ? (
              <button type="button" class="message-bell__action" disabled={store.loading} onClick={() => void store.loadMore()}>
                {store.loading ? t("common.loading") : t("common.msg.loadMore")}
              </button>
            ) : (
              <span class="message-bell__panel-end">{t("common.msg.noMore")}</span>
            )}
          </div>
        )}
      </div>
    );

    return () => (
      <div class="message-bell" ref={rootRef}>
        <button
          type="button"
          class="message-bell__trigger"
          aria-label={t("common.msg.title")}
          title={t("common.msg.title")}
          onClick={toggle}
        >
          <svg class="message-bell__icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 22.2a2.4 2.4 0 0 0 2.4-2.4H9.6a2.4 2.4 0 0 0 2.4 2.4Zm7.2-5.6v-1.1l-1.7-1.7V10a5.5 5.5 0 0 0-4.4-5.4v-.9a1.1 1.1 0 1 0-2.2 0v.9A5.5 5.5 0 0 0 6.5 10v3.8L4.8 15.5v1.1Z" />
          </svg>
          {store.unread > 0 && <span class="message-bell__badge">{badgeLabel.value}</span>}
        </button>
        {open.value && renderPanel()}
      </div>
    );
  },
});

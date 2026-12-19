import { defineComponent, onBeforeUnmount, onMounted, ref, type PropType } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@pkg/ui";
// artplayer 5.x 起样式内置于 JS（包 exports 无 css 文件），无需单独引入样式
import Artplayer, { type Option } from "artplayer";
import { reportPlayProgress } from "@/api/playHistory";
import "./index.scss";

/** 从文件名识别浏览器基本无法解码的封装/编码，用于播放前提示与失败后的准确归因 */
function detectUnsupportedFormat(name: string): string {
  const hevc = /(?:^|[.\s_-])(h\.?265|hevc|x265)(?:[.\s_-]|$)/i.test(name);
  const mkv = /\.mkv$/i.test(name);
  if (hevc && mkv) return "H.265/HEVC + MKV";
  if (hevc) return "H.265/HEVC";
  if (mkv) return "MKV";
  const other = name.match(/\.(avi|rmvb|wmv|flv|ts|m2ts)$/i);
  return other ? other[1].toUpperCase() : "";
}

/**
 * 在线播放器弹窗体（2026-10-17 方案C：artplayer 播放器升级，替代裸 video）
 * 直链优先（夸克 CDN 原画 mp4 直连）→ 失败降级后端流代理（一次）；
 * 倍速 / 画中画 / 剖面设置 / 空格与方向键快捷键 / 内建 loading；
 * 播放记录平移：15s 心跳上报 + 关闭/卸载终报 + 上次进度 seek 恢复（B 站式继续观看）。
 */
export default defineComponent({
  name: "VideoPlayModal",
  props: {
    /** 夸克 CDN 原画直链（优先直连，流量不过服务器） */
    directUrl: { type: String, required: true },
    /** 后端流代理端点（直连失败时 onError 降级用） */
    proxyUrl: { type: String, required: true },
    name: { type: String, required: true },
    resolution: { type: String as PropType<string | null>, default: null },
    onClose: { type: Function as PropType<() => void>, required: true },
    /** 播放记录（登录用户才有）：传入即启用心跳上报与进度恢复 */
    history: { type: Object as PropType<{ shareId: string; fid: string; videoTitle?: string; posterPath?: string | null; platform?: string } | null>, default: null },
    /** 上次观看秒数（>0 时打开即 seek 恢复） */
    initialPosition: { type: Number, default: 0 },
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 播放器状态 / 容器引用 / 编码格式提示 ----
    const containerRef = ref<HTMLDivElement | null>(null);
    const error = ref("");
    const formatHint = detectUnsupportedFormat(props.name);
    let art: Artplayer | null = null;
    let usingProxy = false;
    let seekRestored = false;

    // ---- 复制外部播放链接：无法解码的封装给外部播放器用 ----
    const copyExternalUrl = async () => {
      try {
        await navigator.clipboard.writeText(props.proxyUrl);
        message.success(t("sharePublic.card.play.copyExternalDone"));
      } catch {
        message.error(t("sharePublic.card.play.loadFail", { code: "clipboard" }));
      }
    };

    // ---- 播放记录（B 站式）：心跳节流上报 + 关闭/卸载终报 + 上次进度 seek 恢复 ----
    const hist = props.history;
    let lastSentAt = 0;
    const reportNow = (video: HTMLVideoElement) => {
      if (!hist || !Number.isFinite(video.currentTime) || video.currentTime < 1) return;
      lastSentAt = Date.now();
      void reportPlayProgress({
        shareId: hist.shareId,
        fid: hist.fid,
        videoTitle: hist.videoTitle,
        fileName: props.name,
        posterPath: hist.posterPath ?? null,
        platform: hist.platform,
        duration: Number.isFinite(video.duration) ? Math.floor(video.duration) : null,
        position: Math.floor(video.currentTime),
      });
    };
    const onTimeUpdate = (video: HTMLVideoElement) => {
      // 15s 心跳节流；快进/结尾附近也收口
      if (Date.now() - lastSentAt < 15_000) return;
      lastSentAt = Date.now();
      reportNow(video);
    };

    // ---- 初始化播放器：Artplayer 配置 + loadeddata 进度恢复 + error 直连降级代理 ----
    onMounted(() => {
      if (!containerRef.value) return;
      art = new Artplayer({
        container: containerRef.value,
        url: props.directUrl,
        autoplay: true,
        setting: true,
        playbackRate: true,
        aspectRatio: true,
        fullscreen: true,
        fullscreenWeb: true,
        pip: true,
        miniProgressBar: true,
        hotkey: true,
        // 播放器黑底由容器 .video-play-modal__player 的 background: #000 提供（index.scss）；
        // artplayer Option 无 backgroundColor/preload 键（原顶层键被运行时忽略），preload 移入下方 video 属性通道
        // artplayer 的 moreVideoAttr 类型取自 lib.dom 的 HTMLVideoElement 成员集（无 referrerPolicy 声明），
        // 运行时 video 支持 referrer 内容属性；第三方库类型边界一次性收窄
        moreVideoAttr: {
          playsInline: true,
          preload: "metadata",
          // 夸克 CDN 校验 Referer：本地 referer 会 403，必须 no-referrer
          referrerPolicy: "no-referrer",
        } as Option["moreVideoAttr"],
      });

      const video = art.video;


      // 上次进度 seek 恢复（片头附近不恢复；直连→代理降级会二次触发 loadeddata，只恢复一次）
      art.on("video:loadeddata", () => {
        if (seekRestored) return;
        seekRestored = true;
        if (props.initialPosition && props.initialPosition > 30) {
          art!.currentTime = props.initialPosition;
          import("@pkg/ui").then(({ message }) =>
            message.info(t("sharePublic.card.play.restored")),
          );
        }
      });

      // 直连失败（未登录夸克 412 / 直链过期）→ 降级后端流代理重试一次；
      // 代理也失败 → 销毁播放器展示错误层
      art.on("video:error", () => {
        const code = video.error?.code ?? 0;
        if (!usingProxy) {
          usingProxy = true;
          void art?.switchUrl(props.proxyUrl).catch(() => undefined);
          return;
        }
        art?.destroy(false);
        art = null;
        // 错误码 4 = MEDIA_ERR_SRC_NOT_SUPPORTED。对 H.265/HEVC/MKV 等浏览器无法解码的
        // 文件（如 4K HDR HEVC），直链和代理都返回 206 也照样播不了，必须明确告诉用户
        // “不是链接失效”，并给出可用的外部播放器链接，避免误以为后端挂了。
        error.value = formatHint
          ? t("sharePublic.card.play.unsupportedFormat", { format: formatHint })
          : t("sharePublic.card.play.loadFail", { code });
      });

      art.on("video:timeupdate", () => onTimeUpdate(video));
      art.on("video:pause", () => reportNow(video));
    });

    onBeforeUnmount(() => {
      // 关闭弹窗/卸载终报（播放记录收口）
      const video = art?.video;
      if (video && hist) reportNow(video);
      art?.destroy(false);
      art = null;
    });

    return () => (
      <div class="video-play-modal">
        {error.value ? (
          <div class="video-play-modal__error" role="alert">
            <span>{error.value}</span>
            {formatHint && (
              <button type="button" class="video-play-modal__external" onClick={copyExternalUrl}>
                {t("sharePublic.card.play.copyExternal")}
              </button>
            )}
          </div>
        ) : (
          <div ref={containerRef} class="video-play-modal__player" />
        )}
        {formatHint && !error.value && (
          <div class="video-play-modal__format-hint">
            {t("sharePublic.card.play.formatHint", { format: formatHint })}
          </div>
        )}
        <div class="video-play-modal__meta">
          <span class="video-play-modal__name" title={props.name}>
            {props.name}
          </span>
          {props.resolution && <span class="video-play-modal__resolution">{props.resolution}</span>}
        </div>
      </div>
    );
  },
});

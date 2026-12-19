import { message } from "@pkg/ui";
import { useModal } from "@pkg/core";
import { bridgeT } from "@pkg/utils";
import { adminGetFilePlayUrl } from "@/api/share";
import { getPlayProgress } from "@/api/playHistory";
import { useAuthStore } from "@/store/auth";
import VideoPlayModal from "./components/VideoPlayModal";

/** 播放流代理基址（2026-10-17 方案 A，视频流量绕开 CF Tunnel）：
 *  生产配 https://play.fight4beauty.com（DNS Only 灰云直连服务器 443 反代 127.0.0.1:30033，
 *  视频大流量不经 CF 边缘/Vercel 中转）；留空 = 相对路径走页面源站（部署前的回滚位） */
const PLAY_PROXY_BASE = ((import.meta as any).env?.VITE_PLAY_PROXY_BASE as string | undefined) ?? "";
const withPlayProxyBase = (path: string) => `${PLAY_PROXY_BASE}${path}`;

// 播放地址预取（2026-10-17 方案 B）：play-url 全链路 10~20s（后端直链缓存命中 1~2s），
// 把请求提前到 hover/按下动作，点播放复用同一 Promise（复用 b65c9601 详情预取模式）。
// 票据 st 5 分钟有效 → 缓存条目 4 分钟过期；失败不缓存负结果，点击时自然重试
const playUrlPrefetch = new Map<string, { at: number; promise: Promise<any> }>();
const PREFETCH_TTL_MS = 4 * 60 * 1000;

const takeFreshPrefetch = (key: string): Promise<any> | null => {
  const hit = playUrlPrefetch.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > PREFETCH_TTL_MS) {
    playUrlPrefetch.delete(key);
    return null;
  }
  return hit.promise;
};

/**
 * 夸克在线播放 composable（detail 详情页 / work 作品页共用）：
 * 取原画直链播放地址（后端 quark_play_cookie 链路）→ 命令式弹窗播放。
 * 调用方负责权限与平台门控（仅 admin + QUARK 才把回调接进树组件）。
 * 登录用户附带播放记录：打开前查上次进度（seek 恢复），播放中心跳上报（B 站式继续观看）。
 */
export function useQuarkPlay() {
  // ---- 当前播放弹窗句柄（命令式弹窗，内容在关闭时销毁播放器）----
  let playModal: { close?: () => void } | null = null;

  /** hover/pointerdown 预取：提前发起 play-url 请求（同键 TTL 内幂等复用） */
  const prefetchPlayUrl = (shareId: string, fid: string) => {
    const key = `${shareId}:${fid}`;
    const fresh = takeFreshPrefetch(key);
    if (fresh) return fresh;
    const promise = adminGetFilePlayUrl(shareId, fid);
    playUrlPrefetch.set(key, { at: Date.now(), promise });
    promise.then((res: any) => {
      if (!res?.isSuccess()) playUrlPrefetch.delete(key);
    });
    return promise;
  };

  // ---- 预取 → 播放：hover 预取地址复用，登录用户并行查上次进度，命令式弹窗承载播放器 ----
  const openPlayModal = async (
    shareId: string,
    item: { fid: string | null; name: string },
    meta?: { videoTitle?: string; posterPath?: string | null; platform?: string },
  ) => {
    if (!item.fid) {
      message.error(bridgeT("sharePublic.card.play.missingFid"));
      return;
    }
    // 局部常量收窄 fid（闭包内对参数属性的收窄会失效，VideoPlayModal 的 history.fid 要求 string）
    const fid = item.fid;
    const prefetched = takeFreshPrefetch(`${shareId}:${fid}`);
    if (!prefetched) {
      message.loading({ key: "share-play-url", content: bridgeT("sharePublic.card.play.fetchingUrl"), duration: 0 });
    }
    try {
      const [res, progress] = await Promise.all([
        prefetched ?? adminGetFilePlayUrl(shareId, fid),
        // 登录用户才查进度（未登录接口 401，静默忽略）；进度查询失败不阻塞播放
        useAuthStore().userInfo?.id
          ? getPlayProgress(shareId, fid)
          : Promise.resolve(null),
      ]);
      if (!res?.isSuccess()) return; // 失败 toast 已由 reqToast 统一提示
      const data = res.getData();
      if (!data) return;
      const initialPosition = progress?.getData()?.position ?? 0;
      playModal = useModal({
        title: bridgeT("sharePublic.card.onlinePlay"),
        width: 960,
        // 移动端全屏播放（ui-modal-fullscreen）：窄屏或手机横屏（高度 ≤500 的横屏即手机），
        // 桌面保持 960 常规弹窗（UseModalOptions 的键名是驼峰 fullScreen）
        fullScreen: window.matchMedia("(max-width: 768px), (orientation: landscape) and (max-height: 500px)").matches,
        rootClassName: "admin-video-play-modal",
        content: () => (
          <VideoPlayModal
            directUrl={data.directUrl}
            proxyUrl={withPlayProxyBase(data.proxyUrl)}
            name={data.name}
            resolution={data.resolution}
            initialPosition={initialPosition}
            history={useAuthStore().userInfo?.id ? { shareId, fid, videoTitle: meta?.videoTitle, posterPath: meta?.posterPath ?? null, platform: meta?.platform } : null}
            onClose={() => playModal?.close?.()}
          />
        ),
        actions: () => null,
      });
    } finally {
      message.destroy("share-play-url");
    }
  };

  return { openPlayModal, prefetchPlayUrl };
}

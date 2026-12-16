/**
 * Share 类型 · misc：文件播放地址 / 夸克播放配置 / 举报
 * （2026-10-27 自单文件 types.ts 按域拆分，类型定义逐字搬移）
 */

export interface ShareFilePlayUrl {
  /** 后端流代理端点（浏览器直连 CDN 失败时 onError 降级用） */
  proxyUrl: string;
  /** 夸克 CDN 原画直链（浏览器登录夸克时自动携带凭据直连，流量不过服务器） */
  directUrl: string;
  name: string;
  duration: number | null;
  resolution: string | null;
}

export interface QuarkPlayConfigStatus {
  configured: boolean;
  cookiePreview: string;
  updatedAt: string | null;
}

/** C 端公开搜索闸门配置（设置页 search-gates；契约与后端 ShareSearchGateService 同形） */
export interface ShareSearchGates {
  /** true=仅有树/MAGNET/有条目边资源可见（默认口径）；false=无树爬取资源也进公开搜索 */
  requireHasTree: boolean;
  /** true=仅上架资源可见（默认口径）；false=下架资源也可见（高危） */
  requireOnline: boolean;
  /** 来源白名单：默认 crawl+import；可追加 excel（人工收录行） */
  sourceTypes: Array<"crawl" | "import" | "excel">;
}

export interface ShareSearchGatesStatus {
  gates: ShareSearchGates;
  updatedAt: string | null;
  /** 是否保存过配置（false=当前生效值为默认口径） */
  configured: boolean;
}

export interface ShareReportItem {
  id: string;
  reportShareId: string;
  reportType: string;
  reason: string;
  contact: string | null;
  status: number;
  handleNote: string | null;
  createdAt: string;
  /** 关联资源快照（后台列表展示用，后端富化） */
  share?: { id: string; title: string; url: string; platform: string } | null;
}

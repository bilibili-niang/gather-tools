/**
 * 市场情报展示常量（市场情报自动化 Workflow，需求 §6 / 附录 C.7）
 * 展示层单一来源：文案 + 色板 META（前端专属）。
 * 方向键/基准 secid/动作/信心 真源自 2026-11-19 迁入 @zandian/contracts（P1 契约化批次），
 * 此处 re-export 维持既有 import 路径零改动。
 * ⚠️ 红涨绿跌（A股口径，用户明确要求）：POSITIVE=红、NEGATIVE=绿，勿反。
 */
import { DIRECTION_BENCHMARKS, MARKET_DIRECTIONS as DIRECTION_KEYS } from '@zandian/contracts'

// ============ 方向 ============

export interface MarketDirectionOption {
  key: string;
  label: string;
}

export const MARKET_DIRECTIONS: readonly MarketDirectionOption[] = [
  { key: "tech", label: "科技" },
  { key: "bond_dividend_lowvol", label: "国债&红利低波" },
  { key: "pan_market", label: "全市场ETF" }
];
/** 方向 labelKey（AM 批并列，key 为后端 parity，label 中文保留兜底） */
export const MARKET_DIRECTION_KEY: Record<string, string> = {
  tech: "market.ui.direction.tech",
  bond_dividend_lowvol: "market.ui.direction.bondDividendLowvol",
  pan_market: "market.ui.direction.panMarket"
};

export type MarketDirectionKey = string;

export { DIRECTION_BENCHMARKS }

export const DIRECTION_META: Record<string, { label: string; labelKey: string; benchmark: string; benchmarkName: string; benchmarkNameKey?: string }> = {
  tech: { label: "科技", labelKey: "market.ui.direction.tech", benchmark: "1.000688", benchmarkName: "科创50指数", benchmarkNameKey: "market.ui.benchmark.star50" },
  bond_dividend_lowvol: { label: "国债&红利低波", labelKey: "market.ui.direction.bondDividendLowvol", benchmark: "2.H30269", benchmarkName: "红利低波指数", benchmarkNameKey: "market.ui.benchmark.dividendLowvol" },
  // 全景采集方向（2026-11-10 扩收录）：Top 500 ETF 只采行情，无基准锚、无研判
  pan_market: { label: "全市场ETF", labelKey: "market.ui.direction.panMarket", benchmark: "", benchmarkName: "" }
};

// 方向键集哨兵（contracts 真源 vs 前端展示清单——label 属展示层留本地，键集必须一致）
void DIRECTION_KEYS;


// ============ 红涨绿跌 ============
// 色值收敛为 CSS 变量（common.scss :root 的 --market-up/down/flat，A 股口径亮暗同值）；
// DOM 侧经 changeTone 产出 data-change 档位由页面 scss 控色，禁止行内 style 传色
// （.docs/11-12/代码审查问题修复需求.md P5）

export type ChangeTone = "up" | "down" | "flat";

/** 涨跌档位：涨=up红 / 跌=down绿 / 平与无值=flat灰（A股口径） */
export const changeTone = (v: number | null | undefined): ChangeTone =>
  v === null || v === undefined || v === 0 ? "flat" : v > 0 ? "up" : "down";

/** 涨跌幅展示：+0.08% / -1.20%（带符号两位小数） */
export const changeText = (v: number | null | undefined): string =>
  v === null || v === undefined ? "--" : `${v > 0 ? "+" : ""}${v.toFixed(2)}%`;

/**
 * fundsuggest 候选 → 标的类型（2026-11-16 审查修复 #10）
 * category 实测为粗粒度（东财 ETF 也标「基金」，fixture 20/20）——以代码前缀为主：
 * 5 开头 = 场内基金(etf)；category 含「股」= 股票；其余（0/6 开头股与场外基金无法
 * 按码区分）= fund。type 只驱动持仓穿透白名单（etf）与类型标签——保守漏穿透，
 * 绝不把股票当 ETF 拉持仓（原 watch 页硬编码 etf 即此错）。
 */
export const symbolTypeOf = (code: string, category?: string | null): string => {
  if (code.startsWith("5")) return "etf";
  if (category && category.includes("股")) return "stock";
  return "fund";
};

// ============ 金额档位（§10：单笔几百/几千，上限 3000） ============

export const AMOUNT_LADDER = [500, 1000, 2000, 3000] as const;
export const MAX_AMOUNT = 3000;

// ============ 研判 META ============

export const ACTION_META: Record<string, { label: string; labelKey: string; color: string }> = {
  buy: { label: "买入", labelKey: "market.ui.action.buy", color: "red" },
  reduce: { label: "减仓", labelKey: "market.ui.action.reduce", color: "green" },
  hold: { label: "观望", labelKey: "market.ui.action.hold", color: "default" }
};

export const CONVICTION_META: Record<string, { label: string; labelKey: string; color: string }> = {
  high: { label: "强", labelKey: "market.ui.conviction.high", color: "red" },
  medium: { label: "中", labelKey: "market.ui.conviction.medium", color: "orange" },
  low: { label: "弱", labelKey: "market.ui.conviction.low", color: "default" }
};

export const SLOT_META: Record<string, { label: string; labelKey: string }> = {
  am: { label: "盘前预测", labelKey: "market.ui.slot.am" },
  pm: { label: "晚间复盘", labelKey: "market.ui.slot.pm" }
};

const HIT_META: Record<string, { label: string; labelKey: string; color: string }> = {
  hit: { label: "命中", labelKey: "market.ui.hit.hit", color: "success" },
  miss: { label: "未中", labelKey: "market.ui.hit.miss", color: "error" },
  pending: { label: "待回填", labelKey: "market.ui.hit.pending", color: "default" }
};

export const hitMeta = (hit: boolean | null | undefined): { label: string; labelKey: string; color: string } =>
  hit === true ? HIT_META.hit : hit === false ? HIT_META.miss : HIT_META.pending;

// ============ 数据源 META ============

export const SOURCE_NAME_META: Record<string, string> = {
  eastmoney: "东方财富",
  tencent: "腾讯行情",
  sina: "新浪行情",
  fund: "东财基金",
  cls: "财联社",
  wallstreetcn: "华尔街见闻",
  jin10: "金十数据",
  sina7x24: "新浪 7×24"
};

/** 数据源展示名 key（AM 批并列；value 为后端 parity code 保留） */
export const SOURCE_NAME_KEY: Record<string, string> = {
  eastmoney: "market.ui.source.eastmoney",
  tencent: "market.ui.source.tencent",
  sina: "market.ui.source.sina",
  fund: "market.ui.source.fund",
  cls: "market.ui.source.cls",
  wallstreetcn: "market.ui.source.wallstreetcn",
  jin10: "market.ui.source.jin10",
  sina7x24: "market.ui.source.sina7x24"
};

/** 数据源展示名：t 存在时走并列 key，否则回退中文名（结构兼容既有调用） */
export const sourceName = (key: string | null | undefined, t?: (k: string) => string): string => {
  if (!key) return "--"
  if (t && SOURCE_NAME_KEY[key]) return t(SOURCE_NAME_KEY[key])
  return SOURCE_NAME_META[key] || key
}

/** 数据源选项：带 labelKey，渲染侧统一 translateOptions 范式 */
export const sourceOptions = (keys: string[]): Array<{ value: string; label: string; labelKey?: string }> =>
  keys.map(k => ({ value: k, label: SOURCE_NAME_META[k] ?? k, labelKey: SOURCE_NAME_KEY[k] }))

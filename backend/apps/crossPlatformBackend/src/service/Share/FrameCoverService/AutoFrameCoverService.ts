/**
 * 入库自动截帧触发（2026-12-12）
 *
 * 场景：新资源刮削 not_found（在 enrichForIngest 阶段只查 TMDB/书籍，短剧必然查无），
 * 但新入库资源树是新鲜的、fid 必然匹配——截帧成功率远高于存量老资源。
 *
 * 挂载点：CodeReviewRunner.run 末尾 syncShareItems 之后（条目边已最终确定），
 * 避免入库瞬间 fire-and-forget 的条目边尚未建好导致 generateFrameCover 误判「非单条目」。
 *
 * 防风控：进程内串行队列 + 间隔，绝不并发拉流；异常自吞只记日志，不影响审查/入库主流程。
 * 复用 generateFrameCover 的全部前置校验（QUARK 平台 / 单条目边 / 无海报 / R2 幂等）。
 */
import { info as logInfo, warn as logWarn } from '@/config/log4j'
import { generateFrameCover, pickFirstVideoFid, isR2Configured } from './index'

/** 相邻两条截帧间隔（拉 2MB 视频头 + ffmpeg + R2 PUT，1.5s 防夸克风控） */
const AUTO_INTERVAL_MS = 1500

interface AutoShareInput {
  id: string
  title: string
  platform: string
  tmdbMeta: { notFound?: boolean } | null
  fileTree: any
}

class AutoFrameCoverService {
  private queue: Promise<unknown> = Promise.resolve()

  /**
   * 入队一次「入库后自动截帧」判定（fire-and-forget，内部自吞异常）。
   * 只有满足全部条件才真正截帧：夸克 + notFound 占位 + 有视频 fid + R2 已配置。
   */
  maybeEnqueue(share: AutoShareInput): void {
    // 同步门槛：不满足直接返回，不占用队列
    if (share.platform !== 'QUARK') return
    if (!share.tmdbMeta?.notFound) return
    if (!pickFirstVideoFid(share.fileTree)) return
    if (!isR2Configured()) return

    this.queue = this.queue
      .then(() => this.runOne(share))
      .catch((e: any) => logWarn(`[AutoFrameCover] 异常 ${String(share.id).slice(0, 8)}: ${String(e?.message || e).slice(0, 160)}`))
      .then(() => new Promise((r) => setTimeout(r, AUTO_INTERVAL_MS)))
  }

  private async runOne(share: AutoShareInput): Promise<void> {
    const fid = pickFirstVideoFid(share.fileTree)
    if (!fid) return
    const result = await generateFrameCover(share.id, fid)
    if (result.ok) {
      logInfo(`[AutoFrameCover] 新资源封面生成成功 id=${String(share.id).slice(0, 8)} sec=${result.frameSec} url=${result.url}`)
    } else {
      // 跳过（已有海报/非单条目/R2 对象已存在）与失败都属预期，debug 级不刷屏
      logInfo(`[AutoFrameCover] 跳过/失败 id=${String(share.id).slice(0, 8)}: ${String(result.reason || '').slice(0, 120)}`)
    }
  }
}

export const autoFrameCoverService = new AutoFrameCoverService()

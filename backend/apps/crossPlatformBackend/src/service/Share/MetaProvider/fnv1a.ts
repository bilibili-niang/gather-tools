/**
 * FNV-1a 32 位稳定正数哈希——字符串外部 ID → tmdbId:BIGINT 体系的统一映射
 *
 * 背景：googlebooks volumeId / 优酷 showId / 豆瓣 subject id 都是字符串 ID，与
 * manualBind 的 externalId:number、share_film.tmdbId:BIGINT 体系冲突。映射为 32 位
 * 稳定正数哈希（碰撞概率极低；万一碰撞表现为两本书同一作品组，量级可接受）。
 * 此前三处 provider 各自复制同一实现（youkuMetaProvider.hashYoukuShowId /
 * googlebooksMetaProvider.hashVolumeId），2026-10-09 抽出共用。
 */
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

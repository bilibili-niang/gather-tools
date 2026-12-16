// 腾讯地图 GL JS SDK 全局对象类型（异步加载，无 npm 类型）
// 真源：apps/admin/env.d.ts 的 declare global TMap 块（@pkg/utils/src/map.ts 依赖此全局，
// admin 程序由其 env.d.ts 提供；@pkg/ui 独立 typecheck 程序不含 admin 文件，故此处镜像一份——
// 改动须两处同步）。文件须为模块上下文（export {}）才能 declare global。
export {}

declare global {
  namespace TMap {
    class Map {
      constructor(container: HTMLElement, options?: MapOptions)
      setCenter(center: LngLat): void
      setZoom(zoom: number): void
      getCenter(): LngLat
      getZoom(): number
      on(event: string, handler: (...args: unknown[]) => void): void
      off(event: string, handler: (...args: unknown[]) => void): void
      destroy(): void
      easeTo(state: unknown): void
      [key: string]: unknown
    }
    class LatLng {
      constructor(lat: number, lng: number)
      lat: number
      lng: number
    }
    interface MapOptions {
      center?: LngLat
      zoom?: number
      pitch?: number
      rotation?: number
      viewMode?: '2D' | '3D'
      showControl?: boolean
      rotatable?: boolean
      [key: string]: unknown
    }
    interface LngLat {
      lat: number
      lng: number
    }
  }
}

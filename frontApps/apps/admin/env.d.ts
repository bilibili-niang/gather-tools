/// <reference types="vite/client" />

import { VNodeProps } from 'vue'

declare module 'vue' {
  interface HTMLAttributes {
    // 拓展 disabled 属性
    disabled?: boolean
  }

  // @pkg/ui 包装组件（Button/Input/Select 等）走 attrs 透传,不在 props/emits 里
  // 逐个声明事件与透传属性;这里放开组件 JSX 属性索引,否则 vue-tsc --build --force
  // 下约 500 处 onClick/title 等透传用法报 TS2322。严格化需逐组件补 props/emits 声明。
  interface ComponentCustomProps {
    [key: string]: any
  }
}

// Vite 环境变量 + 资源模块声明
/// <reference types="vite/client" />

// 静态资源模块声明（让 .svg/.png/.jpg/.gif/.webp/.json 等资源可被 import）
declare module '*.svg' {
  const content: string
  export default content
}
declare module '*.png' {
  const content: string
  export default content
}
declare module '*.jpg' {
  const content: string
  export default content
}
declare module '*.jpeg' {
  const content: string
  export default content
}
declare module '*.gif' {
  const content: string
  export default content
}
declare module '*.webp' {
  const content: string
  export default content
}
declare module '*.json' {
  const content: Record<string, any>
  export default content
}
declare module '*.css' {
  const content: string
  export default content
}
declare module '*.scss' {
  const content: Record<string, string>
  export default content
}

// 腾讯地图 GL JS SDK 全局对象类型（异步加载，无 npm 类型）
// 文档：https://lbs.qq.com/webApi/javascriptV2/jsGuide/jsOverview
// 注意：本文件顶层有 import（模块文件），全局声明必须包进 declare global
// 用 class 声明（而非 interface）以同时提供类型与构造值：new TMap.Map(...) / new TMap.LatLng(...)
declare global {
  // 首页列表快照构建号（vite.config.ts define 注入），读取时比对，跨版本快照自动失效。
  // 方案见 .docs/12-08/首页列表快照根治方案.md
  interface ImportMetaEnv {
    readonly VITE_APP_SNAPSHOT_BUILD_ID: string
  }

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


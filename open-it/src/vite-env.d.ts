/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  // 运行时组件实例形状由 vue-tsc 对 SFC 的原生增强接管，此 shim 仅兜非 SFC 导入路径
  const component: DefineComponent<Record<string, never>, Record<string, never>, unknown>
  export default component
}

declare module '*?arraybuffer' {
  const src: ArrayBuffer
  export default src
}

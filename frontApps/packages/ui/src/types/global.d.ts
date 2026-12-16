// 全局类型声明（脚本文件上下文：通配符模块声明只能在此声明，勿把可增补目标写进来——
// 脚本文件里的 declare module '<具体包名>' 是整模块遮蔽而非增补，见 runtime-dom-augment.d.ts 头注）
declare module '*.vue' {
  import { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

declare module '*.scss' {
  const content: string
  export default content
}

declare module '*.css' {
  const content: string
  export default content
}

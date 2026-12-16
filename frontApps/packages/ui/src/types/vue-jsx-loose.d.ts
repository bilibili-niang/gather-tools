// vue JSX 属性透传增补（真源：apps/admin/env.d.ts 的 declare module 'vue' 块，改动须两处同步）
// 背景：@pkg/ui 包装组件（Button/Input/Select/Menu 等）走 attrs 透传，不在 props/emits 里
// 逐个声明事件与透传属性；ComponentCustomProps 的索引签名放开组件 JSX 属性检查，否则
// vue-tsc 下约 500 处 onClick/popupClassName 等透传用法报 TS2322（admin 侧同款注释实录）。
// 严格化需逐组件补 props/emits 声明——独立技术债，勿在本文件里"顺手收紧"。
// 本文件须为模块上下文（export {}）：脚本文件里的 declare module 'vue' 会整体遮蔽真实 vue 包。
export {}

declare module 'vue' {
  interface HTMLAttributes {
    // 拓展 disabled 属性（同 admin env.d.ts）
    disabled?: boolean
  }

  interface ComponentCustomProps {
    [key: string]: any
  }
}

/**
 * @pkg/json-render
 *
 * @json-render/vue 官方库的统一出口包装包。
 *
 * 职责边界：
 * 1. 【版本隔离】@json-render 尚在 0.x（0.23.x），minor 升级即可能伴随 breaking change。
 *    所有使用方只 import 本包，上游 API 变动统一在此消化，app 层零改动。
 * 2. 【依赖边界收敛】上游 peer 依赖 zod v4，而本仓库 code-scope app 使用 zod v3。
 *    zod v4 只允许出现在本包内部，禁止从出口泄露 zod 类型到公共 API 签名上
 *    （否则使用方会被迫安装 zod v4 类型）。`z` 为受控出口：仅供使用方声明
 *    catalog 组件 props schema（json-render 的正常消费场景），不得用于其他用途。
 * 3. 【约定收敛】catalog / registry 就近放首个使用方的业务目录（如 admin
 *    market/watch/catalog.ts），出现第二个消费方再把通用部分上提到本包。
 *
 * 使用方式：
 * ```ts
 * import { Renderer, defineCatalog, defineRegistry, schema, z } from '@pkg/json-render';
 * ```
 */
export * from '@json-render/vue';
// vue 主出口不含 schema 子路径与 core 的 catalog 工厂，显式补齐
export { schema } from '@json-render/vue/schema';
export { defineCatalog } from '@json-render/core';
// zod v4 受控出口：仅供 catalog props schema 声明使用（见职责 2）
export { z } from 'zod';

// jr-* 通用皮肤层（职责 3 的落地）：面板容器/标题区/弱化文本/加载容器，
// import 即全局注入，消费方无需显式引入。见 src/style.scss 头注释。
import './src/style.scss';

/**
 * 运行时路径别名引导（必须是 main.ts 的第一个 import——module-alias 通过劫持 CJS require
 * 生效，晚于任何被别名模块的 import 就不生效）：
 *   - '@' → 本目录（ts-node 源码态 = src，编译态 = dist/src，main.ts 原语义不变）
 *   - 编译产物运行（node dist/src/main.js）时 @behind/* → 各包 dist JS：
 *     包 package.json exports 指向 TS 源码（供 ts-node/tsc 消费），node 直接加载不了；
 *     dist/src 距 backend/ 固定 4 层，本地与容器挂载（backend→/app）布局一致
 */
import { addAliases } from 'module-alias'
import path from 'path'

addAliases({
  '@': __dirname
})
if (__dirname.split(path.sep).includes('dist')) {
  addAliases({
    '@behind/utils': path.resolve(__dirname, '../../../../packages/utils/dist/index.js'),
    '@behind/common': path.resolve(__dirname, '../../../../packages/shared/dist/index.js')
  })
}

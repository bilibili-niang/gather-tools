// tauri build 后置脚本：把散落在 target 深层的产物收集到 open-it/.dist/
// （免安装 exe + NSIS 安装包），取用不用再钻 target 目录。.dist/ 已入 gitignore。
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url))) // open-it/
const outDir = join(root, '.dist')
const releaseDir = join(root, 'src-tauri', 'target', 'release')
const nsisDir = join(releaseDir, 'bundle', 'nsis')

mkdirSync(outDir, { recursive: true })
copyFileSync(join(releaseDir, 'openit-tauri.exe'), join(outDir, 'openit-tauri.exe'))

const copied = ['openit-tauri.exe']
try {
  for (const name of readdirSync(nsisDir)) {
    if (name.endsWith('.exe')) {
      copyFileSync(join(nsisDir, name), join(outDir, name))
      copied.push(name)
    }
  }
} catch {
  // NSIS bundle 未生成（如 --no-bundle）时只收集免安装 exe
}

console.log('[after-build] 产物已收集到 open-it/.dist/：')
for (const name of copied) console.log(`  .dist/${name}`)

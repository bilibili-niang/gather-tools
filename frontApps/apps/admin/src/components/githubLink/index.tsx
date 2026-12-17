/**
 * 顶栏 GitHub 仓库跳转（12-17 用户需求：语言切换左侧加项目 GitHub 入口）
 *
 * 定位：独立于 LocaleToggle 的纯外链图标，职责单一——只负责跳转到项目仓库。
 * 宿主顶栏（LandingHeader / MainLayout）自行决定摆放位置（语言切换左侧）。
 *
 * 视觉：与 MessageBell 触发器同款 34px 图标按钮语言（透明底、secondary 色、hover 主色淡底）。
 * 图标：复用登录弹窗 authFlow.tsx 中已验证的 GitHub octicon path，保持品牌图标一致，零新增依赖。
 */
import { defineComponent } from 'vue'
import './index.scss'

/** 项目仓库地址（与 git remote origin 一致；public 指向的是 gather-tools，勿混淆） */
const GITHUB_REPO_URL = 'https://github.com/bilibili-niang/frontAndBehind'

export default defineComponent({
  name: 'GithubLink',
  setup() {
    return () => (
      <a
        class="github-link"
        href={GITHUB_REPO_URL}
        target="_blank"
        rel="noopener noreferrer"
        title="GitHub"
        aria-label="GitHub"
      >
        <svg class="github-link__icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
          <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
        </svg>
      </a>
    )
  }
})

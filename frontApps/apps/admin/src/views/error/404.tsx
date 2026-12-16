/**
 * 404 兜底页(独立实现,不依赖后台动态路由/菜单加载状态)
 * 背景:core 的 Exception404 与 isRoutesLoading 动态路由体系耦合,
 * 未匹配路由在布局外渲染时会永远停在「加载中」分支。
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import { Button } from '@pkg/ui'
import { useRouter } from 'vue-router'
import './404.scss'

export default defineComponent({
  name: 'NotFoundPage',
  setup() {
    const { t } = useI18n();
    const router = useRouter()
    return () => (
      <div class="not-found-page">
        <div class="not-found-page__code">404</div>
        <p class="not-found-page__desc">{t("sharePublic.card.error.notFound")}</p>
        <Button type="primary" onClick={() => router.replace('/')}>
          {t("sharePublic.card.error.backHome")}
        </Button>
      </div>
    )
  }
})

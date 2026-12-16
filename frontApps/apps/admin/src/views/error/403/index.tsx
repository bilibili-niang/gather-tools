import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import { useRouter } from 'vue-router'
import { Button } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '无权访问',
  description: '抱歉，你没有权限访问此页面。请联系管理员获取相应权限。',
  keywords: ['403', '无权访问', '权限不足'],
  requiresAuth: false,
  hideInMenu: true,
  order: 0
}

export default defineComponent({
  name: 'Error403',
  setup() {
    const { t } = useI18n();
    const router = useRouter()

    const handleBack = () => {
      router.replace('/')
    }

    return () => (
      <div class="error-403">
        <div class="error-403__content">
          <div class="error-403__code">403</div>
          <div class="error-403__msg">{t("sharePublic.card.error.noPerm")}</div>
          <Button type="primary" onClick={handleBack}>{t("sharePublic.card.error.backHome")}</Button>
        </div>
      </div>
    )
  }
})

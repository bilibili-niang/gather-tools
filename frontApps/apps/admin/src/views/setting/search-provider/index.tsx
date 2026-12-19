/**
 * 搜索接口配置页
 * 路由：/setting/search-provider
 * 职责：管理网盘爬取使用的搜索供应商配置
 * 子组件：SearchProviderManager
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import type { RouteMeta } from '@/router/routeMeta'
import SearchProviderManager from './components/SearchProviderManager'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '搜索接口配置',
  description: '管理网盘爬取使用的搜索接口，支持 SerpAPI 和博查API。',
  keywords: ['搜索接口', 'SerpAPI', '博查API', '网盘爬取'],
  order: 10,
  requiresAuth: true,
  role: 'admin'
}

export default defineComponent({
  name: 'SearchProviderSetting',
  setup() {
    const { t } = useI18n();
    return () => (
      <div class="search-provider-setting">
        <div class="search-provider-setting__header">
          <div>
            <p>{t("setting.provider.pageDesc")}</p>
          </div>
        </div>

        <SearchProviderManager />
      </div>
    )
  }
})
import { defineComponent } from 'vue'
import { UserDropdown } from '@pkg/ui'
import ThemeToggle from '../themeToggle'
import ThemeColorPicker from '../themeColorPicker'
import { useUserDropdown } from '@/composables/useUserDropdown'

/**
 * 应用级用户下拉菜单
 * LandingHeader 和 MainLayout 共用此组件
 */
export default defineComponent({
  name: 'AppUserDropdown',
  setup() {
    const { auth, userName, avatar, initials, menuItems } = useUserDropdown()

    return () =>
      auth.isLogin ? (
        <UserDropdown
          userName={userName.value}
          avatar={avatar.value}
          initials={initials.value}
          menuItems={menuItems.value}
          v-slots={{
            infoRight: () => (
              <>
                <ThemeToggle />
                <ThemeColorPicker />
              </>
            )
          }}
        />
      ) : null
  }
})

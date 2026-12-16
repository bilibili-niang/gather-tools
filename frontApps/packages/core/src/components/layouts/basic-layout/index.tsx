import { computed, defineComponent, KeepAlive, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { RouterView, useRoute } from 'vue-router'
import './style.scss'
import './style.dark.scss'
import './style.a.scss'
import './style.b.scss'
import './style.c.scss'

import useAppStore, { openSettings } from '../../../stores/app'
import { Badge, Empty, Icon, message, Modal, Popover, Spin, Tooltip } from '@pkg/ui'
import Apps from './apps'
import Menu from './menu'
import PageLabel from './label'
import Breadcrumb from './breadcrumb'
import useBasicLayoutStore from '../../../stores/basic-layout'
import useUserStore from '../../../stores/user'
import useBackgroundTask from '../../../hooks/useBackgroundTask'
import emitter from '../../../utils/emitter'
import { PREFIX_CLS } from '@pkg/config'

import defaultAvatar from '../../../assets/default-avatar.svg'
import uuid from '../../../utils/uuid'
import { Exception404 } from '../../../router'
import { renderAnyNode } from '@pkg/utils'

const exclusion = ['CommonDeckPage']

const getRouterView = (key?: any) => {
  return (
    <div class={`${PREFIX_CLS}-basic-layout__router-view-content ui-scrollbar`}>
      <RouterView>
        {(scope: any) => {
          const Component = scope.Component
          // 确保不渲染空的 Component
          if (!Component) return null
          
          const isKeepAlive = scope.route.meta.keepAlive !== false
          
          // 如果是 RouterView 本身（嵌套路由容器），直接渲染，不包裹 KeepAlive
          // 避免 <KeepAlive><RouterView /></KeepAlive> 的错误结构
          if (Component.type.name === 'RouterView' || Component.type === RouterView) {
             return <component is={Component} />
          }

          return isKeepAlive ? (
            <KeepAlive exclude={[scope.route.name, ...exclusion]}>
              <component is={Component} key={scope.route.fullPath || uuid()} />
            </KeepAlive>
          ) : (
            <component is={Component} />
          )
        }}
      </RouterView>
    </div>
  )
}

const BasicLayout = defineComponent({
  name: 'BasicLayout',
  props: {
    logo: {},
    customButtons: {}
  },
  setup(props, { slots }) {
    const route = useRoute()
    const userStore = useUserStore()
    const { userInfo } = storeToRefs(userStore)

    const appStore = useAppStore()
    const basicLayoutStore = useBasicLayoutStore()

    const { theme } = storeToRefs(appStore)
    const isLayoutA = computed(() => theme.value.layout === 'layoutA')
    const isLayoutB = computed(() => theme.value.layout === 'layoutB')
    const isLayoutC = computed(() => theme.value.layout === 'layoutC')
    const clickHandler = (name: string) => {
      // message.success(`你点击了「${name}」，好像没有什么事情发生`)
    }

    const showLabelTab = computed(() => {
      return route.matched[0]?.meta?.showLabelTab === true
    })

    const showBreadcrumb = computed(() => {
      return (
        route.path !== '/' &&
        route.matched[route.matched.length - 1]?.meta?.showBreadcrumb !== false &&
        route.matched[0]?.meta?.showBreadcrumb === true
      )
    })

    const userPopoverVisible = ref(false)

    const taskCount = ref(0)
    const refreshTaskCount = () => {
      // 后台任务计数刷新
    }
    let timer: NodeJS.Timeout
    onMounted(() => {
      timer = setTimeout(() => {
        refreshTaskCount()
      }, 600)
    })

    onBeforeUnmount(() => {
      clearTimeout(timer)
    })

    // emitter.on('refreshTaskCount', refreshTaskCount)
    emitter.on('setTaskCount', (c) => {
      taskCount.value = c as number
    })

    const FuncButtons = () => {
      const tooltipPlacament = isLayoutA.value ? 'bottom' : 'right'
      return (
        <>
          {renderAnyNode(props.customButtons ?? basicLayoutStore.basicLayoutProps.customButtons)}
          <Tooltip title="后台任务" placement={tooltipPlacament}>
            <Badge size="small" status="warning" offset={[-8, 8]} count={taskCount.value}>
              <div
                class="basic-layout__icon-button clickable"
                onClick={() => {
                  useBackgroundTask()
                }}
              >
                <Icon name="task-fill"></Icon>
              </div>
            </Badge>
          </Tooltip>
          <Tooltip title="设置" placement={tooltipPlacament}>
            <div class="basic-layout__icon-button clickable" onClick={() => openSettings()}>
              <Icon name="settings-fill"></Icon>
            </div>
          </Tooltip>
        </>
      )
    }

    const User = () => {
      return (
      <Popover
        trigger="click"
        overlayClassName="basic-layout__user-popover"
        placement={isLayoutA.value ? 'bottomRight' : 'rightTop'}
        autoAdjustOverflow={false}
        open={userPopoverVisible.value}
        onOpenChange={(v: boolean) => (userPopoverVisible.value = v)}
        content={
          <div class="basic-layout__user-popover-content">
            <div class="__item">
              <span class="__label">账号</span>
              <span class="__value">{userInfo.value?.account}</span>
            </div>
            <div class="__item">
              <span class="__label">昵称</span>
              <span class="__value">{userInfo.value?.name}</span>
            </div>
            <div class="__divider"></div>
            <div
              class="__item clickable"
              onClick={() => {
                import('../../../router').then(({ default: router }) => {
                  router.push('/setting/profile')
                })
                userPopoverVisible.value = false
              }}
            >
              <span class="__label">账号设置</span>
              <Icon class="__value" name="people-top-card"></Icon>
            </div>
            <div
              class="__item clickable"
              onClick={() => {
                useUserStore().logout()
                userPopoverVisible.value = false
              }}
            >
              <span class="__label">退出登录</span>
              <iconpark-icon class="__value" name="logout"></iconpark-icon>
            </div>
          </div>
        }
      >
        <div class="basic-layout__user-avatar clickable">
          {/* @ts-ignore */}
          <img src={userInfo.value?.avatar || defaultAvatar} alt=""/>
          <iconpark-icon class="switch" name="toggler"></iconpark-icon>
          {isLayoutA.value && (
            <>
              <div class="company-name">{userInfo.value?.name || '用户'}</div>
              <iconpark-icon name="down"></iconpark-icon>
            </>
          )}
        </div>
      </Popover>
    )}
    const CurrentApp = () => {
      return null
    }

    return () => {
      const MenuRender = <Menu/>

      // console.log(MenuRender)

      if (basicLayoutStore.pageOnly) {
        return (
          <div class={`${PREFIX_CLS}-basic-layout__router-view page-only`}>
            {showLabelTab.value && <PageLabel/>}
            {showBreadcrumb.value && <Breadcrumb/>}
            {getRouterView('basic-layout-router-view')}
            {slots.default?.() ?? (route.path === '/' && <IndexPage/>)}
          </div>
        )
      }

      return (
        <div class={`${PREFIX_CLS}-basic-layout`} data-layout={theme.value.layout}>
          {isLayoutA.value && (
            <div class={`${PREFIX_CLS}-basic-layout__nav`}>
              {/* Logo */}
              <div class="basic-layout__brand">
                {CurrentApp() || (slots.logo?.() ?? props.logo ?? basicLayoutStore.logo ?? <Icon name="logo"></Icon>)}
              </div>
              <div class="basic-layout__apps">{<Apps/>}</div>
              <FuncButtons/>
              <User/>
            </div>
          )}

          <main class={`${PREFIX_CLS}-basic-layout__main`}>
            {isLayoutB.value && (
              <div class={`${PREFIX_CLS}-basic-layout__nav`}>
                <div class="basic-layout__brand">
                  {CurrentApp() || (slots.logo?.() ?? props.logo ?? basicLayoutStore.logo ?? <Icon name="logo"></Icon>)}
                </div>
                <div class="basic-layout__apps">{<Apps/>}</div>
                <User/>
                <FuncButtons/>
              </div>
            )}
            {/* 侧边栏 */}
            {(MenuRender || isLayoutC.value) && (
              <div class={`${PREFIX_CLS}-basic-layout__sider`}>
                {isLayoutC.value && (
                  <div class={`${PREFIX_CLS}-basic-layout__nav`}>
                    <div class="basic-layout__brand">
                      {CurrentApp() ||
                        (slots.logo?.() ?? props.logo ?? basicLayoutStore.logo ?? <Icon name="logo"></Icon>)}
                    </div>
                    <div class="basic-layout__icon-button-container">
                      <FuncButtons/>
                      <User/>
                    </div>
                    <div class="basic-layout__apps">{<Apps/>}</div>
                  </div>
                )}
                {MenuRender}
              </div>
            )}
            <div class={`${PREFIX_CLS}-basic-layout__router-view`}>
              {showLabelTab.value && <PageLabel/>}
              {showBreadcrumb.value && <Breadcrumb/>}
              {getRouterView('basic-layout-router-view')}
              {slots.default?.() ?? (route.path === '/' && <IndexPage/>)}
            </div>
          </main>
        </div>
      )
    }
  }
})

export default BasicLayout

export const BasicLayoutException = defineComponent({
  setup(props) {
    return () => {
      return (
        <div>
          <BasicLayout>
            <Exception404/>
          </BasicLayout>
        </div>
      )
    }
  }
})

export const IndexPage = defineComponent({
  setup(props) {
    return () => {
      return <div></div>
    }
  }
})

import { defineComponent } from 'vue'
import Popover from '../popover'
import Icon from '../icon'
import Button from '../button'
import './index.scss'

interface MenuItem {
  label: string
  onClick: () => void
  danger?: boolean
}

export default defineComponent({
  name: 'UserDropdown',
  props: {
    userName: { type: String, default: '用户' },
    avatar: { type: String, default: null },
    initials: { type: String, default: 'U' },
    menuItems: { type: Array as () => MenuItem[], default: () => [] },
    showLoginRegister: { type: Boolean, default: false },
  },
  emits: ['login', 'register'],
  setup(props, { emit, slots }) {
    return () => (
      <Popover
        trigger={['hover', 'click']}
        placement="bottomRight"
        overlayClassName="user-dropdown-popover"
        v-slots={{
          content: () => (
            <div class="user-dropdown">
              {props.avatar || props.userName ? (
                <>
                  <div class="user-dropdown__info">
                    <div class="user-dropdown__avatar">
                      {props.avatar ? (
                        <img src={props.avatar} alt="avatar" />
                      ) : (
                        <span class="user-dropdown__initials">{props.initials}</span>
                      )}
                    </div>
                    <div class="user-dropdown__detail">
                      <span class="user-dropdown__name">{props.userName}</span>
                    </div>
                  </div>
                  {slots.infoRight ? (
                    <div class="user-dropdown__info-right">
                      {slots.infoRight()}
                    </div>
                  ) : null}
                  <div class="user-dropdown__divider" />
                  {props.menuItems.map((item, index) => (
                    <button
                      key={index}
                      class={[
                        'user-dropdown__item',
                        item.danger ? 'user-dropdown__item--danger' : '',
                      ]}
                      onClick={item.onClick}
                    >
                      {item.label}
                    </button>
                  ))}
                </>
              ) : (
                <div class="user-dropdown__auth">
                  <Button variant="text" onClick={() => emit('login')}>
                    登录
                  </Button>
                  <Button type="primary" onClick={() => emit('register')}>
                    注册
                  </Button>
                </div>
              )}
            </div>
          ),
        }}
      >
        <button class="user-dropdown__trigger" aria-label="用户菜单">
          <div class="user-dropdown__avatar">
            {props.avatar ? (
              <img src={props.avatar} alt="avatar" />
            ) : (
              <span class="user-dropdown__initials">{props.initials}</span>
            )}
          </div>
          <Icon name="down-solid" class="user-dropdown__caret" />
        </button>
      </Popover>
    )
  },
})

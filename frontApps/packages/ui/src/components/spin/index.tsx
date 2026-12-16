// 全局 Spin 指示器:七个小球竖列左右交替游动成波浪
// 复刻 codepen.io/patrikhjelm/pen/DZNOpb(尺寸缩放适配 Spin,颜色跟随主题主色)
import { defineComponent } from 'vue'
import { Spin as AntSpin } from 'ant-design-vue'
import './style.scss'

const BallIndicator = defineComponent({
  name: 'UiSpinBallIndicator',
  setup() {
    return () => (
      <div class="ice-spin-balls" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} class="ice-spin-ball" />
        ))}
      </div>
    )
  },
})

// 全局替换默认 loading 圆点:业务层所有 <Spin> 与组件内部的 Spin 均生效
AntSpin.setDefaultIndicator({ indicator: BallIndicator })

export default AntSpin

import { defineComponent } from 'vue'
import LandingHeader from '@/components/landing/LandingHeader'
// 页面组件在 @pkg/resume 包内，包不能反向引 app 侧组件，由宿主壳包装站点固定 header
import { ResumeHome } from '@pkg/resume'
import './index.scss'

export default defineComponent({
  name: 'ResumeHomeShell',
  setup() {
    return () => (
      <div class="resume-home-shell">
        <LandingHeader />
        <ResumeHome />
      </div>
    )
  }
})

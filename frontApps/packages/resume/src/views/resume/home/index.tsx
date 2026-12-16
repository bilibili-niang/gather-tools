import './index.scss'
import { defineComponent, ref, nextTick } from 'vue'
import { Button, Tabs, TabPane, Spin, message } from '@pkg/ui'
import { $resumeList } from '@pkg/core'
import { useGsapList } from '@pkg/utils'
import ResumeCard from './components/resumeCard'

export default defineComponent({
  setup() {
    const dataList = ref<any[]>([])
    const loading = ref(true)
    const loadError = ref(false)
    const { animate } = useGsapList('.resume-card-item')

    const init = async () => {
      loadError.value = false
      loading.value = true
      try {
        // 后端 size 上限 100, 首页卡片墙单页拉取 (2026-11-12: 原 size 9999 全量拉表)
        const res: any = await $resumeList({ size: 100, current: 1 })
        if (!res?.success) {
          message.error(res?.msg || '加载失败')
          loadError.value = true
          return
        }
        dataList.value = res.data.records
        // 数据更新后重新触发动画
        nextTick(() => {
          animate()
        })
      } catch (e: any) {
        message.error(e?.response?.data?.msg || e?.message || '加载失败')
        loadError.value = true
      } finally {
        loading.value = false
      }
    }

    init()

    return () => (
      <div class="resume-home-page">
        <div class="tabs-container p-3">
          <Tabs>
            <TabPane key={1} tab={'我的简历'} class="resume-grid-container">
              {loading.value && (
                <div class="resume-load-loading">
                  <Spin />
                  <span>加载中...</span>
                </div>
              )}
              {loadError.value && (
                <div class="resume-load-error">
                  <span>简历加载失败</span>
                  <Button variant="text" onClick={() => init()}>重新加载</Button>
                </div>
              )}
              {!loading.value && (
                <div class="resume-card-item">
                  <ResumeCard empty={true}/>
                </div>
              )}
              {dataList.value.map((p: any) => (
                <div class="resume-card-item" key={p.id}>
                  <ResumeCard data={p}/>
                </div>
              ))}
            </TabPane>
            {/* 投递记录 tab (2026-11-12 扩展⑧): 独立页 iframe-free 直跳 */}
            <TabPane key={2} tab={'投递记录'}>
              <div class="deliver-tab-entry">
                <span>追踪每份简历的投递进展 (投递中 / 已查看 / 约面 / 已拒 / offer)</span>
                <Button color="primary" onClick={() => (window as any).__router__?.push('/resume/deliver')}>进入投递记录</Button>
              </div>
            </TabPane>
          </Tabs>
        </div>
      </div>
    )
  }
})

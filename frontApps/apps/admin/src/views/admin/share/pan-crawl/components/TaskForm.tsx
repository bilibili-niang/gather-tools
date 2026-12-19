/**
 * 网盘爬取 - 创建任务表单组件（页面私有组件）
 *
 * 职责：填写并提交爬取任务，支持两种模式：
 *       - 手动（manual）：输入关键词列表（换行/逗号分隔），逐词搜索；
 *       - 自动（auto）：配置每词页数、关键词来源（豆瓣/猫眼）、豆瓣标签，由后端批量生成关键词。
 *       公共字段：搜索后缀、备注。提交成功清空本轮输入但保留配置，便于连续创建。
 * 上游：由 pan-crawl/index.tsx 的创建任务 Drawer 挂载，提交后 emit('created') 关闭抽屉。
 * 数据源：usePanCrawlStore.submitCreateTask / submitting。
 * 注：关键词数量、冷却天数、搜索接口已写死在后端，表单不再提供（2026-09-09 传参简化）。
 */
import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber, Select, message } from '@pkg/ui'
import { usePanCrawlStore } from '@/store/pan-crawl'

export default defineComponent({
  name: 'TaskForm',
  emits: ['cancel', 'created'],
  setup(_, { emit }) {
    const { t } = useI18n()
    // ---- 数据源：网盘爬取 store ----
    const store = usePanCrawlStore()
    // ---- 表单状态：模式 + 手动关键词 + 自动模式配置 + 公共字段 ----
    const mode = ref<'auto' | 'manual'>('manual')
    const keywords = ref('')
    const pageLimit = ref<number | undefined>(3)
    const searchSuffix = ref('4K 夸克网盘 百度网盘 阿里云盘')
    const remark = ref('')
    // auto 模式可视化配置
    // 2026-09-09 传参简化：关键词数量（后端写死 20）/ 冷却天数（写死 10 天）/ 搜索接口（恒走默认 provider）
    // 三个配置已从接口摘除，表单不再提供
    const keywordSources = ref<string[]>(['douban', 'maoyan'])
    const doubanTags = ref<string[]>(['热门'])

    const sourceOptions = [
      { label: '豆瓣', value: 'douban' },
      { label: '猫眼', value: 'maoyan' }
    ]
    const doubanTagOptions = [
      { label: '热门（电影）', value: '热门' },
      { label: '高分（电影）', value: '高分' },
      { label: '电视剧', value: '电视剧' },
      { label: '综艺', value: '综艺' }
    ]

    // ---- 提交：按模式组装 payload → 调 store 建任务 → 成功清空输入并通知宿主 ----
    const handleSubmit = async () => {
      const payload: any = {
        mode: mode.value,
        searchSuffix: searchSuffix.value.trim() || undefined,
        remark: remark.value.trim() || undefined,
        pageLimit: pageLimit.value
      }

      if (mode.value === 'manual') {
        const list = keywords.value
          .split(/[\n,，]/)
          .map(item => item.trim())
          .filter(Boolean)
        if (list.length === 0) {
          message.warning(t('shareAdmin.crawl.manualRequired'))
          return
        }
        payload.keywords = list
      } else {
        // 自动模式透传关键词来源 / 豆瓣标签
        payload.keywordSources = keywordSources.value.length ? keywordSources.value : undefined
        payload.doubanTags = doubanTags.value.length ? doubanTags.value : undefined
      }

      const res = await store.submitCreateTask(payload)
      if (res?.isSuccess()) {
        // 清空本轮手工输入；模式/后缀等配置保留，便于连续创建
        keywords.value = ''
        remark.value = ''
        emit('created')
      }
    }

    return () => (
      <div class="pan-crawl-task-form">
        <div class="pan-crawl-task-form__field">
          <span>{t('shareAdmin.crawl.modeLabel')}</span>
          <div class="pan-crawl-mode-switch" role="tablist" aria-label={t('shareAdmin.crawl.modeLabel')}>
            <button
              class={{ 'pan-crawl-mode-switch__item': true, 'is-active': mode.value === 'manual' }}
              type="button"
              onClick={() => { mode.value = 'manual' }}
            >{t('shareAdmin.crawl.manualMode')}</button>
            <button
              class={{ 'pan-crawl-mode-switch__item': true, 'is-active': mode.value === 'auto' }}
              type="button"
              onClick={() => { mode.value = 'auto' }}
            >{t('shareAdmin.crawl.autoMode')}</button>
          </div>
        </div>

        {mode.value === 'manual' ? (
          <div class="pan-crawl-task-form__field">
            <span>{t('shareAdmin.crawl.keywords')}</span>
            <Input
              type="textarea"
              v-model={keywords.value}
              rows={4}
              placeholder={t('shareAdmin.crawl.keywordsPh')}
            />
          </div>
        ) : (
          <div class="pan-crawl-form-grid">
            <label>
              <span>{t('shareAdmin.crawl.pagesPerKeyword')}</span>
              <InputNumber v-model={pageLimit.value} min={1} max={100} />
            </label>
            <label>
              <span>{t('shareAdmin.crawl.keywordSource')}</span>
              <Select
                mode="multiple"
                v-model={keywordSources.value}
                options={sourceOptions}
                placeholder={t('shareAdmin.crawl.sourcePh')}
              />
            </label>
            <label>
              <span>{t('shareAdmin.crawl.doubanTags')}</span>
              <Select
                mode="multiple"
                v-model={doubanTags.value}
                options={doubanTagOptions}
                placeholder={t('shareAdmin.crawl.tagsPh')}
              />
            </label>
          </div>
        )}

        <div class="pan-crawl-form-grid">
          <label>
            <span>{t('shareAdmin.crawl.searchSuffix')}</span>
            <Input v-model={searchSuffix.value} placeholder={t('shareAdmin.crawl.suffixPh')} />
          </label>
          <label>
            <span>{t('shareAdmin.crawl.remark')}</span>
            <Input v-model={remark.value} placeholder={t('shareAdmin.crawl.remarkPh')} />
          </label>
        </div>

        <div class="pan-crawl-task-form__actions">
          <Button onClick={() => emit('cancel')}>{t('core.confirm.cancel')}</Button>
          <Button type="primary" loading={store.submitting} onClick={handleSubmit}>{t('shareAdmin.crawl.submit')}</Button>
        </div>
      </div>
    )
  }
})

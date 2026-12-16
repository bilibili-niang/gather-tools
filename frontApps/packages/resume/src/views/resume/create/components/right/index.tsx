import './index.scss'
import { defineComponent, computed, ref, watch } from 'vue'
import { Button, DatePicker, Input, Textarea, UploadImage, Icon } from '@pkg/ui'
import { SchemaForm } from '@pkg/jsf'
import { useResumeStore } from '@pkg/resume'
import { requestUploadFile } from '@pkg/core'
import { FONT_PRESETS } from '../../../../../constants/fonts'
import { markdownGlobalSchema, markdownChapterSchema, createPageStyleSchema, createPageDividerSchema } from './schemas'
import PolishButton from './components/polishButton'

/** 模板清单 (2026-11-12 扩展③): 与 ThemeConfig.templateId 取值对齐 */
const TEMPLATE_LIST = [
  { id: 'modern', label: '现代' },
  { id: 'classic', label: '经典' },
  { id: 'minimal', label: '极简' }
] as const

/** 字体选项 (2026-11-17 样式补全): 值为完整 font-family 栈，单源见 constants/fonts.ts */
const FONT_OPTIONS = FONT_PRESETS.map((p: { value: string; label: string }) => ({ value: p.value, label: p.label }))

/**
 * 日期字段 (2026-11-17 编写打磨①): YYYY.MM 日历选择替代手输，与存量 45 个日期值格式一致。
 * allowPresent 用于 endDate——「至今」勾选写 '至今'（存量 3 处自动呈现勾选态），
 * 取消勾选清空重选。原生 checkbox 与编辑器质量弹窗 radio 同先例。
 */
const DateField = ({ value, onChange, allowPresent = false }: {
  value?: string
  onChange: (v: string) => void
  allowPresent?: boolean
}) => {
  const isPresent = allowPresent && value === '至今'
  return (
    <div class="date-field">
      <DatePicker
        class="date-field__picker"
        value={isPresent ? undefined : value || undefined}
        format="YYYY.MM"
        valueFormat="YYYY.MM"
        placeholder="选择日期"
        allowClear
        disabled={isPresent}
        onChange={(v: string | null) => onChange(v ?? '')}
      />
      {allowPresent && (
        <label class="date-field__present">
          <input
            type="checkbox"
            checked={isPresent}
            onChange={(e: Event) => onChange((e.target as HTMLInputElement).checked ? '至今' : '')}
          />
          <span>至今</span>
        </label>
      )}
    </div>
  )
}
// 必须显式声明 props (2026-11-17 实测 bug)：函数组件不声明时 Vue 把父级 value/onChange/
// allowPresent 全部当 attrs fallthrough 到根 div——父级 onChange 变成原生 change 监听，
// checkbox 的 change 冒泡触发后父 update 直接收到 Event 对象（画布出现 [object Event]、
// picker 显示 Invalid Date）。声明为组件 props 后不再落到 DOM。
;(DateField as any).props = {
  value: { type: String },
  onChange: { type: Function, required: true },
  allowPresent: { type: Boolean, default: false }
}

export default defineComponent({
  name: 'resume-right',
  setup() {
    const store = useResumeStore()

    // 技能模块级行文本视图: 本地态承载输入 (光标稳定), 每次输入直写 store 同步画布/左栏
    const skillsText = ref('')
    watch(
      () => store.activeModuleId,
      (id) => {
        if (id === 'skills') skillsText.value = store.getSkillsText()
      },
      { immediate: true }
    )
    const onSkillsInput = (v: any) => {
      skillsText.value = String(v ?? '')
      store.setSkillsFromText(skillsText.value)
    }

    // 获取当前选中的数据
    const currentData = computed(() => {
      const { activeModuleId, activeModuleType, content } = store
      if (!activeModuleId) return null

      if (activeModuleType === 'style') {
        return { pagePadding: store.themeConfig.pagePadding }
      }

      // 全局 Markdown 样式 (2026-11-17 修复): 此前未处理 markdown-style, currentData 恒为 null,
      // 面板被 currentData 门挡死, 左栏「Markdown 样式」点了永远显示「未选中组件」
      if (activeModuleType === 'markdown-style') {
        return { markdownConfig: store.themeConfig.markdownConfig }
      }

      if (activeModuleId === 'profile') return content.profile
      if (activeModuleId === 'skills') return { detail: store.getSkillsText() } // 模块级行文本视图

      // 列表型数据
      const listMap: Record<string, keyof typeof content> = {
        education: 'educations',
        work: 'experiences',
        project: 'projects',
        award: 'awards',
        skills: 'skills'
      }
      const listKey = listMap[activeModuleType || '']
      if (listKey && Array.isArray(content[listKey])) {
        return (content[listKey] as any[]).find(item => item.id === activeModuleId)
      }
      return null
    })

    // 更新字段通用方法
    const update = (key: string, val: any) => {
      const { activeModuleId, activeModuleType } = store
      if (!activeModuleId) return

      if (activeModuleId === 'profile') {
        store.updateModuleData('profile', { [key]: val })
        return
      }

      if (activeModuleType === 'style') {
        store.updateTheme({ [key]: val })
        return
      }

      if (activeModuleId === 'skills') {
        // 模块级视图统一走 store 技能读写入口 (行文本经 setSkillsFromText 映射为 SkillItem[])
        if (key === 'detail') store.setSkillsFromText(val)
        return
      }

      const listMap: Record<string, any> = {
        education: 'educations',
        work: 'experiences',
        project: 'projects',
        award: 'awards',
        skills: 'skills'
      }
      const listKey = listMap[activeModuleType || '']
      if (listKey) {
        store.updateListItem(listKey, activeModuleId, { [key]: val })
      }
    }

    // 写回当前章节项的 markdownStyle (2026-11-17 铺开 SchemaForm 后的整树写法, 替代原逐路径 update)
    const writeChapterMarkdownStyle = (val: any) => {
      const { activeModuleId, activeModuleType } = store
      if (!activeModuleId) return

      const listMap: Record<string, 'educations' | 'experiences' | 'projects' | 'awards' | 'skills'> = {
        education: 'educations',
        work: 'experiences',
        project: 'projects',
        award: 'awards',
        skills: 'skills'
      }
      const listKey = listMap[activeModuleType || '']
      if (!listKey) return

      store.updateListItem(listKey, activeModuleId, { markdownStyle: val })
    }

    // 渲染模式切换组件
    const RenderModeToggle = ({ value, onChange }: { value: string; onChange: (v: 'normal' | 'markdown') => void }) => (
      <div class="render-mode-toggle">
        <div
          class={['mode-btn', value !== 'markdown' && 'active']}
          onClick={() => onChange('normal')}
        >
          常规
        </div>
        <div
          class={['mode-btn', value === 'markdown' && 'active']}
          onClick={() => onChange('markdown')}
        >
          Markdown
        </div>
      </div>
    )

    // Markdown 样式配置组件 (2026-11-17 铺开 SchemaForm): 未显式覆盖的字段回显全局默认值,
    // 用户调整后整树落 item.markdownStyle (此后该章节不再继承对应键)
    const MarkdownStyleConfig = () => {
      const globalDefaults = store.themeConfig.markdownConfig
      const itemStyle = currentData.value?.markdownStyle || {}
      const value = {
        padding: { ...globalDefaults.padding, ...itemStyle.padding },
        paragraphGap: itemStyle.paragraphGap ?? globalDefaults.paragraphGap
      }
      return (
        <div class="field-section">
          <div class="field-section-title">Markdown 样式</div>
          <SchemaForm
            schema={markdownChapterSchema as any}
            value={value}
            theme="compact"
            onChange={(val: any) => writeChapterMarkdownStyle(val)}
          />
        </div>
      )
    }

    return () => (
      <div class="resume-right">
        {!currentData.value && (
          <div class="panel-empty">
            <div class="panel-empty-title">未选中组件</div>
            <div class="panel-empty-hint">在左侧选择组件，<br />或直接点击画布中的模块进行编辑</div>
          </div>
        )}

        {currentData.value && (
          <div class="panel">
            {/* 基本信息表单 */}
            {store.activeModuleType === 'profile' && (
              <div class="field-group">
                <div class="field-block"><div class="field-label">头像</div>
                  <UploadImage 
                    value={currentData.value.avatar} 
                    size={90}
                    onUpload={async (file: File) => {
                      const res: any = await requestUploadFile(file)
                      return res?.data?.url || ''
                    }}
                    onUpdate:value={(url: string) => update('avatar', url)}
                  />
                </div>
                <div class="field-block"><div class="field-label">姓名</div><Input value={currentData.value.name} onUpdate:modelValue={(v: any) => update('name', v)} /></div>
                <div class="field-block"><div class="field-label">职位/头衔</div><Input value={currentData.value.title} onUpdate:modelValue={(v: any) => update('title', v)} /></div>
                <div class="field-block"><div class="field-label">电话</div><Input value={currentData.value.phone} onUpdate:modelValue={(v: any) => update('phone', v)} /></div>
                <div class="field-block"><div class="field-label">邮箱</div><Input value={currentData.value.email} onUpdate:modelValue={(v: any) => update('email', v)} /></div>
                <div class="field-block"><div class="field-label">现居城市</div><Input value={currentData.value.location} onUpdate:modelValue={(v: any) => update('location', v)} /></div>
              </div>
            )}

            {/* 个人总结表单（独立） */}
            {store.activeModuleType === 'summary' && (
              <div class="field-group">
                {/* 渲染设置章节 */}
                <div class="field-section">
                  <div class="field-section-title">渲染设置</div>
                  <div class="field-block">
                    <div class="field-label">渲染模式</div>
                    <RenderModeToggle
                      value={store.content.profile.summaryRenderMode || 'normal'}
                      onChange={(v) => store.updateModuleData('profile', { summaryRenderMode: v })}
                    />
                  </div>
                </div>

                <div class="field-section">
                  <div class="field-section-title-row">
                    <div class="field-section-title">个人简介</div>
                    <PolishButton fieldType="summary" value={store.content.profile.summary} onUpdateValue={(v: string) => store.updateModuleData('profile', { summary: v })} />
                  </div>
                  <div class="field-block">
                    <Textarea rows={6} value={store.content.profile.summary} onUpdate:value={(v: any) => store.updateModuleData('profile', { summary: v })} />
                    {(store.content.profile.summaryRenderMode || 'normal') === 'markdown' && (
                      <div class="markdown-hint">
                        支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 页面样式配置 */}
            {store.activeModuleType === 'style' && (
              <div class="field-group">
                {/* 模板选择 (2026-11-12 扩展③): 3 套排版即时切换 */}
                <div class="field-section">
                  <div class="field-section-title">模板</div>
                  <div class="template-grid">
                    {TEMPLATE_LIST.map(t => (
                      <div
                        key={t.id}
                        class={['template-card', store.themeConfig.templateId === t.id && 'active']}
                        onClick={() => store.updateTheme({ templateId: t.id })}
                      >
                        <div class={`template-thumb template-thumb--${t.id}`}>
                          <span class="thumb-line thumb-title" />
                          <span class="thumb-line" />
                          <span class="thumb-line" />
                        </div>
                        <span class="template-name">{t.label}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 主题样式 (2026-11-17 铺开 SchemaForm): schema 驱动, 平铺键 1:1 映射 themeConfig;
                    按 templateId 裁剪被模板隐藏的配置 (极简无分隔线开关) */}
                <SchemaForm
                  schema={createPageStyleSchema(FONT_OPTIONS, store.themeConfig.templateId) as any}
                  value={store.themeConfig}
                  theme="compact"
                  onChange={(val: any) => store.updateTheme(val)}
                />

                {/* 分隔线明细跟随开关 + 模板条件渲染 (极简整组隐藏, 经典只留粗细) */}
                {store.themeConfig.blockDividerEnabled !== false && (
                  <SchemaForm
                    schema={createPageDividerSchema(store.themeConfig.templateId) as any}
                    value={store.themeConfig}
                    theme="compact"
                    onChange={(val: any) => store.updateTheme(val)}
                  />
                )}
              </div>
            )}

            {/* 教育经历表单 */}
            {store.activeModuleType === 'education' && (
               <div class="field-group">
                 {/* 渲染设置章节 */}
                 <div class="field-section">
                   <div class="field-section-title">渲染设置</div>
                   <div class="field-block">
                     <div class="field-label">渲染模式</div>
                     <RenderModeToggle
                       value={currentData.value.renderMode}
                       onChange={(v) => update('renderMode', v)}
                     />
                   </div>
                 </div>

                 {/* Markdown 样式配置 - 仅在 Markdown 模式下显示 */}
                 {currentData.value.renderMode === 'markdown' && <MarkdownStyleConfig />}

                 {/* 样式章节 - 控制元素排列方向 */}
                  <div class="field-section">
                    <div class="field-section-title">样式设置</div>
                    <div class="field-block">
                      <div class="field-label">排列方向</div>
                      <div class="layout-toggle">
                        <div
                          class={['layout-btn', store.themeConfig.educationLayout === 'vertical' && 'active']}
                          onClick={() => store.updateTheme({ educationLayout: 'vertical' })}
                          title="竖向排列"
                        >
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="4" width="18" height="4" rx="1"/>
                            <rect x="3" y="10" width="18" height="4" rx="1"/>
                            <rect x="3" y="16" width="18" height="4" rx="1"/>
                          </svg>
                        </div>
                        <div
                          class={['layout-btn', store.themeConfig.educationLayout === 'horizontal' && 'active']}
                          onClick={() => store.updateTheme({ educationLayout: 'horizontal' })}
                          title="横向排列"
                        >
                          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="6" width="8" height="4" rx="1"/>
                            <rect x="3" y="14" width="8" height="4" rx="1"/>
                            <rect x="13" y="6" width="8" height="4" rx="1"/>
                            <rect x="13" y="14" width="8" height="4" rx="1"/>
                          </svg>
                        </div>
                      </div>
                    </div>
                  </div>

                 <div class="field-section">
                   <div class="field-section-title">基本信息</div>
                   <div class="field-block"><div class="field-label">学校名称</div><Input value={currentData.value.school} onUpdate:modelValue={(v: any) => update('school', v)} /></div>
                   <div class="field-block"><div class="field-label">专业</div><Input value={currentData.value.major} onUpdate:modelValue={(v: any) => update('major', v)} /></div>
                   <div class="flex gap-2">
                      <div class="field-block field-block-grow"><div class="field-label">学历</div><Input value={currentData.value.degree} onUpdate:modelValue={(v: any) => update('degree', v)} /></div>
                   </div>
                   <div class="flex gap-2">
                      <div class="field-block field-block-grow"><div class="field-label">开始时间</div><DateField value={currentData.value.startDate} onChange={(v) => update('startDate', v)} /></div>
                      <div class="field-block field-block-grow"><div class="field-label">结束时间</div><DateField value={currentData.value.endDate} onChange={(v) => update('endDate', v)} allowPresent /></div>
                   </div>
                 </div>

                 <div class="field-section">
                   <div class="field-section-title-row">
                     <div class="field-section-title">描述</div>
                     <PolishButton fieldType="education" value={currentData.value.description} onUpdateValue={(v: string) => update('description', v)} />
                   </div>
                   <div class="field-block">
                     <Textarea rows={6} value={currentData.value.description} onUpdate:value={(v: any) => update('description', v)} />
                     {currentData.value.renderMode === 'markdown' && (
                       <div class="markdown-hint">
                         支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                       </div>
                     )}
                   </div>
                 </div>
               </div>
            )}

            {/* 工作经历表单 */}
            {store.activeModuleType === 'work' && (
               <div class="field-group">
                 {/* 渲染设置章节 */}
                 <div class="field-section">
                   <div class="field-section-title">渲染设置</div>
                   <div class="field-block">
                     <div class="field-label">渲染模式</div>
                     <RenderModeToggle
                       value={currentData.value.renderMode}
                       onChange={(v) => update('renderMode', v)}
                     />
                   </div>
                 </div>

                 {/* Markdown 样式配置 - 仅在 Markdown 模式下显示 */}
                 {currentData.value.renderMode === 'markdown' && <MarkdownStyleConfig />}

                 <div class="field-section">
                   <div class="field-section-title">基本信息</div>
                   <div class="field-block"><div class="field-label">公司名称</div><Input value={currentData.value.company} onUpdate:modelValue={(v: any) => update('company', v)} /></div>
                   <div class="field-block"><div class="field-label">职位</div><Input value={currentData.value.position} onUpdate:modelValue={(v: any) => update('position', v)} /></div>
                   <div class="flex gap-2">
                      <div class="field-block field-block-grow"><div class="field-label">开始时间</div><DateField value={currentData.value.startDate} onChange={(v) => update('startDate', v)} /></div>
                      <div class="field-block field-block-grow"><div class="field-label">结束时间</div><DateField value={currentData.value.endDate} onChange={(v) => update('endDate', v)} allowPresent /></div>
                   </div>
                 </div>

                 <div class="field-section">
                   <div class="field-section-title-row">
                     <div class="field-section-title">工作内容</div>
                     <PolishButton fieldType="work" value={currentData.value.description} onUpdateValue={(v: string) => update('description', v)} />
                   </div>
                   <div class="field-block">
                     <Textarea rows={8} value={currentData.value.description} onUpdate:value={(v: any) => update('description', v)} />
                     {currentData.value.renderMode === 'markdown' && (
                       <div class="markdown-hint">
                         支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                       </div>
                     )}
                   </div>
                 </div>
               </div>
            )}

            {/* 项目经历表单 */}
            {store.activeModuleType === 'project' && (
               <div class="field-group">
                 {/* 渲染设置章节 */}
                 <div class="field-section">
                   <div class="field-section-title">渲染设置</div>
                   <div class="field-block">
                     <div class="field-label">渲染模式</div>
                     <RenderModeToggle
                       value={currentData.value.renderMode}
                       onChange={(v) => update('renderMode', v)}
                     />
                   </div>
                 </div>

                 {/* Markdown 样式配置 - 仅在 Markdown 模式下显示 */}
                 {currentData.value.renderMode === 'markdown' && <MarkdownStyleConfig />}

                 <div class="field-section">
                   <div class="field-section-title">基本信息</div>
                   <div class="field-block"><div class="field-label">项目名称</div><Input value={currentData.value.name} onUpdate:modelValue={(v: any) => update('name', v)} /></div>
                   <div class="field-block"><div class="field-label">担任角色</div><Input value={currentData.value.role} onUpdate:modelValue={(v: any) => update('role', v)} /></div>
                   <div class="flex gap-2">
                      <div class="field-block field-block-grow"><div class="field-label">开始时间</div><DateField value={currentData.value.startDate} onChange={(v) => update('startDate', v)} /></div>
                      <div class="field-block field-block-grow"><div class="field-label">结束时间</div><DateField value={currentData.value.endDate} onChange={(v) => update('endDate', v)} allowPresent /></div>
                   </div>
                 </div>

                 <div class="field-section">
                   <div class="field-section-title-row">
                     <div class="field-section-title">项目描述</div>
                     <PolishButton fieldType="project" value={currentData.value.description} onUpdateValue={(v: string) => update('description', v)} />
                   </div>
                   <div class="field-block">
                     <Textarea rows={8} value={currentData.value.description} onUpdate:value={(v: any) => update('description', v)} />
                     {currentData.value.renderMode === 'markdown' && (
                       <div class="markdown-hint">
                         支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                       </div>
                     )}
                   </div>
                 </div>
               </div>
            )}

            {/* 获奖表单 */}
            {store.activeModuleType === 'award' && (
              <div class="field-group">
                {/* 渲染设置章节 */}
                <div class="field-section">
                  <div class="field-section-title">渲染设置</div>
                  <div class="field-block">
                    <div class="field-label">渲染模式</div>
                    <RenderModeToggle
                      value={currentData.value.renderMode}
                      onChange={(v) => update('renderMode', v)}
                    />
                  </div>
                </div>

                {/* Markdown 样式配置 - 仅在 Markdown 模式下显示 */}
                {currentData.value.renderMode === 'markdown' && <MarkdownStyleConfig />}

                <div class="field-section">
                  <div class="field-section-title">基本信息</div>
                  <div class="field-block"><div class="field-label">奖项名称</div><Input value={currentData.value.name} onUpdate:modelValue={(v: any) => update('name', v)} /></div>
                  <div class="flex gap-2">
                    <div class="field-block field-block-grow"><div class="field-label">级别</div><Input value={currentData.value.level} onUpdate:modelValue={(v: any) => update('level', v)} /></div>
                    <div class="field-block field-block-grow"><div class="field-label">颁发机构</div><Input value={currentData.value.org} onUpdate:modelValue={(v: any) => update('org', v)} /></div>
                  </div>
                  <div class="field-block"><div class="field-label">获奖时间</div><DateField value={currentData.value.date} onChange={(v) => update('date', v)} /></div>
                </div>

                <div class="field-section">
                  <div class="field-section-title-row">
                    <div class="field-section-title">详细说明</div>
                    <PolishButton fieldType="award" value={currentData.value.detail} onUpdateValue={(v: string) => update('detail', v)} />
                  </div>
                  <div class="field-block">
                    <Textarea rows={6} value={currentData.value.detail} onUpdate:value={(v: any) => update('detail', v)} />
                    {currentData.value.renderMode === 'markdown' && (
                      <div class="markdown-hint">
                        支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* 技能单项表单 (点画布或左栏具体技能项) */}
            {store.activeModuleType === 'skills' && store.activeModuleId !== 'skills' && currentData.value && (
               <div class="field-group">
                 {/* 渲染设置章节 */}
                 <div class="field-section">
                   <div class="field-section-title">渲染设置</div>
                   <div class="field-block">
                     <div class="field-label">渲染模式</div>
                     <RenderModeToggle
                       value={currentData.value.renderMode}
                       onChange={(v) => update('renderMode', v)}
                     />
                   </div>
                 </div>

                 {/* Markdown 样式配置 - 仅在 Markdown 模式下显示 */}
                 {currentData.value.renderMode === 'markdown' && <MarkdownStyleConfig />}

                 <div class="field-section">
                   <div class="field-section-title">技能内容</div>
                   <div class="field-block">
                     <div class="field-label">技能名称</div>
                     <Input value={currentData.value.name} onUpdate:modelValue={(v: any) => update('name', v)} />
                     {currentData.value.renderMode === 'markdown' && (
                       <div class="markdown-hint">
                         支持 **粗体**、*斜体*、`代码`、[链接](url)、# 标题、- 列表、{'>'} 引用 等语法
                       </div>
                     )}
                   </div>
                 </div>
               </div>
            )}

            {/* 技能模块级行文本视图 (点左栏"专业技能"标题, 批量增删) */}
            {store.activeModuleId === 'skills' && (
              <div class="field-group">
                <div class="field-section">
                  <div class="field-section-title">技能列表</div>
                  <div class="field-block">
                    <div class="field-label">每行一个技能</div>
                    <Textarea rows={8} value={skillsText.value} onUpdate:value={onSkillsInput} />
                    <div class="markdown-hint">回车换行分隔, 左栏与画布实时同步</div>
                  </div>
                </div>
              </div>
            )}

            {/* Markdown 样式配置 (2026-11-17 打样迁移 SchemaForm): schema 驱动, 全量写回 markdownConfig */}
            {store.activeModuleType === 'markdown-style' && (
              <div class="field-group">
                <SchemaForm
                  schema={markdownGlobalSchema as any}
                  value={store.themeConfig.markdownConfig}
                  theme="compact"
                  onChange={(val: any) => store.updateTheme({ markdownConfig: val })}
                />
              </div>
            )}

          </div>
        )}
      </div>
    )
  }
})

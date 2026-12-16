import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { downloadText } from '../utils/download'
import { dockerRunToCompose } from '../utils/formatTools'

export const routeMeta: RouteMeta = {
  title: 'Docker 命令转配置文件',
  description: 'docker run 命令转 docker-compose.yml（常用参数映射，附差异提示）。',
  keywords: ['docker', 'compose', 'docker run', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** docker run → compose（W5），内核见 utils/formatTools.ts */
export default defineComponent({
  name: 'ToolsDockerRunToCompose',
  setup() {
    const { t } = useI18n()
    const input = ref('docker run -d --name web -p 8080:80 -v /srv/html:/usr/share/nginx/html:ro --restart unless-stopped nginx:alpine')

    const result = computed(() => {
      if (!input.value.trim()) return null
      try {
        return { ok: true as const, ...dockerRunToCompose(input.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const download = () => {
      if (!result.value?.ok) return
      downloadText(result.value.yaml, 'docker-compose.yml', 'text/yaml')
    }

    return () => (
      <ToolPageShell title={t('tools.item.docker-run-to-docker-compose-converter.title')} description={t('tools.item.docker-run-to-docker-compose-converter.desc')}>
        <div class="tool-plain__panel">
          <Input type="textarea"
            value={input.value}
            autoSize={{ minRows: 3, maxRows: 8 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value ? (
            <p class="tool-plain__label">{t('tools.ui.dockerHint')}</p>
          ) : !result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <>
              {result.value.warnings.length ? (
                <>
                  <div class="tool-plain__controls">
                    {result.value.warnings.map((w) => (
                      <Tag key={w} color="orange">{w}</Tag>
                    ))}
                  </div>
                  <div class="tool-plain__divider" />
                </>
              ) : null}
              <Input type="textarea" value={result.value.yaml} readonly autoSize={{ minRows: 8, maxRows: 20 }} />
              <div class="transform-pane__actions">
                <Button type="primary" onClick={() => copyText(result.value?.ok ? result.value.yaml : '', t('tools.ui.copiedCompose'))}>
                  {t('tools.ui.copyShort')}
                </Button>
                <Button onClick={download}>{t('tools.ui.downloadCompose')}</Button>
              </div>
            </>
          )}
        </div>
      </ToolPageShell>
    )
  }
})

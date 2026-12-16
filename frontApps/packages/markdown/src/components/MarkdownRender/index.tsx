import { defineComponent, computed, h } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { MarkdownRenderProps } from '../../types';
import './style.scss';

export default defineComponent({
  name: 'MarkdownRender',
  props: {
    content: {
      type: String,
      required: true
    },
    config: {
      type: Object as () => MarkdownRenderProps['config'],
      required: true
    },
    className: {
      type: String,
      default: ''
    }
  },
  setup(props) {
    // marked 解析后经 DOMPurify 白名单净化再 innerHTML（XSS 单点防线；代码块已被 marked 转义为实体，不受净化影响）
    const parsedHtml = computed(() => {
      return DOMPurify.sanitize(marked.parse(props.content, {
        breaks: true,
        gfm: true
      }) as string);
    });

    // 计算 CSS 变量
    const cssVars = computed(() => {
      const c = props.config;
      return {
        '--md-padding-top': `${c.padding.top}px`,
        '--md-padding-right': `${c.padding.right}px`,
        '--md-padding-bottom': `${c.padding.bottom}px`,
        '--md-padding-left': `${c.padding.left}px`,
        '--md-paragraph-gap': `${c.paragraphGap}px`,
        '--md-h1-size': `${c.heading.h1.fontSize}px`,
        '--md-h1-weight': c.heading.h1.fontWeight,
        '--md-h1-color': c.heading.h1.color,
        '--md-h1-mt': `${c.heading.h1.marginTop}px`,
        '--md-h1-mb': `${c.heading.h1.marginBottom}px`,
        '--md-h2-size': `${c.heading.h2.fontSize}px`,
        '--md-h2-weight': c.heading.h2.fontWeight,
        '--md-h2-color': c.heading.h2.color,
        '--md-h2-mt': `${c.heading.h2.marginTop}px`,
        '--md-h2-mb': `${c.heading.h2.marginBottom}px`,
        '--md-h3-size': `${c.heading.h3.fontSize}px`,
        '--md-h3-weight': c.heading.h3.fontWeight,
        '--md-h3-color': c.heading.h3.color,
        '--md-h3-mt': `${c.heading.h3.marginTop}px`,
        '--md-h3-mb': `${c.heading.h3.marginBottom}px`,
        '--md-h4-size': `${c.heading.h4.fontSize}px`,
        '--md-h4-weight': c.heading.h4.fontWeight,
        '--md-h4-color': c.heading.h4.color,
        '--md-h4-mt': `${c.heading.h4.marginTop}px`,
        '--md-h4-mb': `${c.heading.h4.marginBottom}px`,
        '--md-list-indent': `${c.list.indent}px`,
        '--md-list-gap': `${c.list.itemGap}px`,
        '--md-bullet-color': c.list.bulletColor,
        '--md-code-bg': c.code.background,
        '--md-code-radius': `${c.code.borderRadius}px`,
        '--md-code-padding': `${c.code.padding}px`,
        '--md-code-size': `${c.code.fontSize}px`,
        '--md-bq-border-color': c.blockquote.borderColor,
        '--md-bq-border-width': `${c.blockquote.borderWidth}px`,
        '--md-bq-bg': c.blockquote.background,
        '--md-bq-padding': `${c.blockquote.padding}px`,
        '--md-link-color': c.link.color,
        '--md-link-underline': c.link.underline ? 'underline' : 'none',
        '--md-hr-color': c.hr.color,
        '--md-hr-height': `${c.hr.height}px`,
        '--md-hr-my': `${c.hr.marginY}px`
      };
    });

    return () => h('div', {
      class: ['markdown-render', props.className],
      style: cssVars.value,
      innerHTML: parsedHtml.value
    });
  }
});

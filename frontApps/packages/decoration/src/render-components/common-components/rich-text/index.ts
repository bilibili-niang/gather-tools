import { defineDecorationComponent } from '../../defineDecorationComponent'

export default defineDecorationComponent({
  key: 'rich-text',
  name: '图文',
  version: '0.1.0',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render')
})

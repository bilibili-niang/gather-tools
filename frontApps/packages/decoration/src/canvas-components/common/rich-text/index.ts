import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'rich-text',
  name: '图文',
  version: '0.1.0',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render')
})

import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'float-button',
  name: '悬浮按钮',
  version: '0.1.0',
  thumbnail: '',
  fixed: true,
  type: 'common',
  render: () => import('./render')
})

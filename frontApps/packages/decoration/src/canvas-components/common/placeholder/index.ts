import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'placeholder',
  name: '空白分隔',
  version: '0.1.0',
  thumbnail: '',
  images: ['https://image-c-dev.weimobwmc.com/qa-saas-wxbiz/d093bad4b7e8497e8f068e00827fe2fe.gif'],
  type: 'common',
  render: () => import('./render')
})

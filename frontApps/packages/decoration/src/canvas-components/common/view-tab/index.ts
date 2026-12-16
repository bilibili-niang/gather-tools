import { defineDeckComponent } from '../../defineDeckComponent'

export default defineDeckComponent({
  key: 'view-tab',
  name: '分页切换',
  version: '0.1.0',
  thumbnail: '',
  images: [],
  type: 'common',
  render: () => import('./render'),
  nestRelation: {
    allowedChildren: {
      includes: ['view-tab-container']
    }
  }
})

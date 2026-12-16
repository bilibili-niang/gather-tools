import request from '../request'

/** 获取系统页面版本列表（key + version，供 system-page store 比对本地缓存） */
const getSystemPagesVersion = () => {
  return request({
    url: '/decorate/system/all',
    withMerchantId: true
  })
}

export default getSystemPagesVersion

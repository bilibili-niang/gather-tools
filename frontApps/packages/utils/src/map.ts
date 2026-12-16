
import { TENCENT_MAP_KEY } from '@pkg/config'

/**
 * 异步加载腾讯地图jssdk
 * @returns TMap
 */
export const loadTMap = (): Promise<typeof TMap> => {
  const TMap_URL =
    'https://map.qq.com/api/gljs?v=1.exp&libraries=tools,service,drawing&key=' +
    TENCENT_MAP_KEY +
    '&callback=onMapCallback'
  return new Promise((resolve, reject) => {
    try {
      // 如果已加载直接返回
      if (typeof (<any>window).TMap !== 'undefined') {
        resolve((<any>window).TMap)
        return true
      }
      // 地图异步加载回调处理
      ;(<any>window).onMapCallback = function () {
        resolve((<any>window).TMap)
      }

      // 插入script脚本
      const scriptNode = document.createElement('script')
      scriptNode.setAttribute('type', 'text/javascript')
      scriptNode.setAttribute('src', TMap_URL)
      document.body.appendChild(scriptNode)
    } catch (err) {
      reject(err)
    }
  })
}

/** 格式化距离文本 */
export const formatDistance = (m: number) => {
  const _m = Math.round(m)
  if (Number.isNaN(_m)) return ''
  return _m >= 1000 ? `${Math.round(_m) / 1000}km` : `${_m}m`
}

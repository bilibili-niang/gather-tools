/** 临时:模拟服务内 @/utils 加载方式,定位 ResponseCode undefined(跑完即删) */
import { addAliases } from 'module-alias'
addAliases({ '@': __dirname + '/../src' })

import * as appUtils from '@/utils'

console.log('--- @/utils keys ---')
console.log(Object.keys(appUtils as any).join(','))
console.log('ResponseCode:', typeof (appUtils as any).ResponseCode)
console.log('ctxBody:', typeof (appUtils as any).ctxBody)
console.log('getTokenFromHeader:', typeof (appUtils as any).getTokenFromHeader)

import { ResponseCode } from '@/utils'
console.log('named ResponseCode:', typeof ResponseCode, ResponseCode ? ResponseCode.OK : 'MISSING')

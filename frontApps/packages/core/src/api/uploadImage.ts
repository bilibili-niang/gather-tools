import request from './request'

/**
 * 上传文件
 * @param file 文件对象
 * @returns 上传结果
 */
export const requestUploadFile = (file: File) => {
  const formData = new FormData()
  formData.append('file', file)
  // 后端 Upload 控制器只有 /upload/image 与 /upload/batch，历史上写的 /api/upload 从未存在（404 无人之境）
  return request({
    url: '/api/upload/image',
    method: 'post',
    data: formData,
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  })
}

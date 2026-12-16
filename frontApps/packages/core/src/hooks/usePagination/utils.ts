import type { PaginationData } from '../../api/request'

export const buildPagination = <T>(data: T[]): PaginationData<T> => {
  return {
    records: data,
    total: data.length,
    size: data.length,
    current: 1,
    pages: 1
  }
}

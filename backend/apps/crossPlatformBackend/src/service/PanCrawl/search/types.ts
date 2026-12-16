export interface SearchResult {
  title: string
  url: string
  snippet: string
  /** 页面探索线：候选文本供 extractPanLinks 提链。可由 provider 预填（如 uapi fetch_full
   *  的 full_content 正文 markdown），已预填的不再被 harvestPageCandidates 二次抓页 */
  pageHtml?: string
}

export interface PanLinkCandidate {
  url: string
  extractCode: string | null
  /** search_url=结果直链 / search_text=标题摘要内提取 / page_html=页面探索线（harvester） */
  source: 'search_url' | 'search_text' | 'page_html'
  searchTitle: string
}

export interface SearchPage {
  results: SearchResult[]
  searchUrl: string
  page: number
}

export interface PanCrawlSearchProvider {
  /**
   * 执行搜索
   * @param query 完整查询词（关键词 + suffix）
   * @param page 页码
   * @param suffix 任务配置的搜索后缀（如"网盘 夸克"）。站内搜索类 provider 可选择
   *               忽略后缀只用纯关键词，避免站内搜索匹配过严导致空结果
   */
  search(query: string, page: number, suffix?: string): Promise<SearchPage>
}

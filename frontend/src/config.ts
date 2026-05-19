/**
 * 前端环境配置
 * 从环境变量读取API地址，如果没有则使用默认值
 */

export const config = {
  // Milvus API 服务地址
  milvusApiUrl: import.meta.env.VITE_MILVUS_API_URL || 'http://localhost:3512',

  // Chat 对话服务地址
  chatApiUrl: import.meta.env.VITE_CHAT_API_URL || 'http://localhost:3513',

  // PDF 提取服务地址
  extractionApiUrl: import.meta.env.VITE_EXTRACTION_API_URL || 'http://localhost:3510',

  // 切分服务地址
  chunkApiUrl: import.meta.env.VITE_CHUNK_API_URL || 'http://localhost:3511',
} as const;

// 导出便捷方法
export const getApiUrl = (service: keyof typeof config): string => {
  return config[service];
};

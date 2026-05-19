import { useState, useEffect, useRef } from 'react';
import { X, Upload, FileText, Settings, AlertCircle, CheckCircle, Loader2, Plus, Clock } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { getExtractionMethods, getUploadEndpoint, getDefaultExtractionMethod } from '../src/api/config';
import { config as appConfig } from '../src/config';
import { useUploadTasks } from '../src/context/UploadTaskContext';

interface UploadDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onUpload: (files: File[], kbId: string, config: UploadConfig) => void;
  preselectedKB?: string; // 预选的知识库ID
  isV2?: boolean; // 版本标识
}

interface UploadConfig {
  extractionMode: string; // 支持 v1: 'fast'|'vlm', v2: 'mineru'|'paddleocr'|'deepseek'
  chunkSize: number;
  overlap: number;
  maxPageSpan: number;
  bridgeLength: number;
  chunkingMethod: string;
}

interface KnowledgeBase {
  collection_id: string;
  collection_name: string;
  total_documents: number;
  total_chunks: number;
}

export function UploadDialog({ isOpen, onClose, onUpload, preselectedKB, isV2 = false }: UploadDialogProps) {
  const [selectedKB, setSelectedKB] = useState<string | null>(preselectedKB || null);
  const [files, setFiles] = useState<File[]>([]);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ [key: string]: { status: string; progress: number; currentStep: string; estimatedTime?: number } }>({});
  const [allowBackground, setAllowBackground] = useState(false);
  const { tasks, addTask, updateTask, removeTask } = useUploadTasks();
  const uploadAbortController = useRef<AbortController | null>(null);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [loading, setLoading] = useState(false);
  const [showCreateKB, setShowCreateKB] = useState(false);
  const [newKBName, setNewKBName] = useState('');
  
  // 根据版本初始化配置
  const [config, setConfig] = useState<UploadConfig>({
    extractionMode: getDefaultExtractionMethod(isV2),
    chunkSize: 1500,
    overlap: 200,
    maxPageSpan: 3,
    bridgeLength: 100,
    chunkingMethod: isV2 ? 'ocr_aware' : 'header_recursive',
  });
  
  // 获取当前版本的提取方法列表
  const extractionMethods = getExtractionMethods(isV2);

  // 从Milvus API获取知识库列表
  useEffect(() => {
    if (isOpen) {
      fetchKnowledgeBases();
    }
  }, [isOpen]);

  // 当预选知识库变化时更新选中状态
  useEffect(() => {
    if (preselectedKB) {
      setSelectedKB(preselectedKB);
    }
  }, [preselectedKB]);

  const fetchKnowledgeBases = async () => {
    setLoading(true);
    try {
      // 确保 API URL 不为 undefined
      const baseUrl = appConfig.milvusApiUrl || import.meta.env.VITE_MILVUS_API_URL || 'http://localhost:8000';
      const apiUrl = `${baseUrl}/stats/all`;
      console.log('[UploadDialog] 请求 URL:', apiUrl);
      console.log('[UploadDialog] appConfig.milvusApiUrl:', appConfig.milvusApiUrl);
      console.log('[UploadDialog] import.meta.env.VITE_MILVUS_API_URL:', import.meta.env.VITE_MILVUS_API_URL);
      console.log('[UploadDialog] baseUrl:', baseUrl);

      const response = await fetch(apiUrl);
      console.log('[UploadDialog] 响应状态:', response.status);
      console.log('[UploadDialog] Content-Type:', response.headers.get('content-type'));

      const text = await response.text();
      console.log('[UploadDialog] 响应文本前100字符:', text.substring(0, 100));

      const result = JSON.parse(text);
      console.log('[UploadDialog] 解析成功:', result);

      if (result.status === 'success') {
        const collections = result.data.collections || [];
        
        // ✅ 根据版本过滤知识库
        // V1模式：只显示不带 _v2 后缀的
        // V2模式：只显示带 _v2 后缀的
        const filteredCollections = collections.filter((col: KnowledgeBase) => {
          // 修复：检查 collection_name 而不是 collection_id
          const isV2Collection = col.collection_name.endsWith('_v2');
          return isV2 ? isV2Collection : !isV2Collection;
        });
        
        // ✅ V2模式：去掉显示名称的 _v2 后缀
        const processedCollections = filteredCollections.map((col: KnowledgeBase) => {
          if (isV2 && col.collection_name.endsWith('_v2')) {
            return {
              ...col,
              collection_name: col.collection_name.slice(0, -3)  // 去掉 "_v2"
            };
          }
          return col;
        });
        
        setKnowledgeBases(processedCollections);
      }
    } catch (error) {
      console.error('获取知识库列表失败:', error);
      console.error('[UploadDialog] 错误详情:', error instanceof Error ? error.message : error);
      toast.error('获取知识库列表失败: ' + (error instanceof Error ? error.message : '未知错误'));
    } finally {
      setLoading(false);
    }
  };

  const handleCreateKB = async () => {
    if (!newKBName.trim()) {
      toast.error('请输入知识库名称');
      return;
    }

    try {
      // ✅ V2模式：自动添加 _v2 后缀
      const actualKBName = isV2 ? `${newKBName}_v2` : newKBName;
      
      const baseUrl = appConfig.milvusApiUrl || import.meta.env.VITE_MILVUS_API_URL || 'http://localhost:8000';
      const response = await fetch(
        `${baseUrl}/knowledge_base/create?display_name=${encodeURIComponent(actualKBName)}`,
        { method: 'POST' }
      );
      const result = await response.json();

      if (result.status === 'success') {
        toast.success(result.message);
        setShowCreateKB(false);
        setNewKBName('');
        // 刷新列表并自动选中新创建的知识库
        await fetchKnowledgeBases();
        setSelectedKB(result.collection_id);
      } else {
        toast.error(result.message || '创建知识库失败');
      }
    } catch (error) {
      console.error('创建知识库失败:', error);
      toast.error('创建知识库失败');
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      setFiles(Array.from(e.target.files));
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files) {
      setFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleSubmit = async () => {
    if (!selectedKB || files.length === 0) return;

    setUploading(true);
    setAllowBackground(true);
    const uploadEndpoint = getUploadEndpoint(isV2);
    const selectedKBName = knowledgeBases.find(kb => kb.collection_id === selectedKB)?.collection_name || selectedKB;
    
    // 创建 AbortController 用于取消上传
    uploadAbortController.current = new AbortController();

    try {
      // 逐个上传文件
      for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
        const file = files[fileIndex];
        const fileStartTime = Date.now();
        
        // 创建任务
        const taskId = addTask({
          fileName: file.name,
          kbId: selectedKB,
          kbName: selectedKBName,
          status: 'uploading',
          progress: 0,
          currentStep: '上传文件...',
        });

        setUploadProgress((prev) => ({ 
          ...prev, 
          [file.name]: { status: 'uploading', progress: 0, currentStep: '上传文件...' } 
        }));

        const formData = new FormData();
        formData.append('file', file);
        formData.append('knowledge_base_id', selectedKB);
        formData.append('auto_extract', 'true');
        formData.append('extraction_mode', config.extractionMode);
        formData.append('auto_chunk', 'true');
        formData.append('chunking_method', config.chunkingMethod);
        formData.append('chunk_size', config.chunkSize.toString());
        formData.append('chunk_overlap', config.overlap.toString());
        formData.append('max_page_span', config.maxPageSpan.toString());

        try {
          // 模拟上传进度（实际应该使用 XMLHttpRequest 的 progress 事件）
          const progressInterval = setInterval(() => {
            setUploadProgress((prev) => {
              const current = prev[file.name];
              if (current && current.progress < 30) {
                const newProgress = Math.min(current.progress + 5, 30);
                return {
                  ...prev,
                  [file.name]: { ...current, progress: newProgress }
                };
              }
              return prev;
            });
          }, 200);

          const response = await fetch(uploadEndpoint, {
            method: 'POST',
            body: formData,
            signal: uploadAbortController.current.signal,
          });

          clearInterval(progressInterval);

          // 更新进度：上传完成，开始提取
          updateTask(taskId, {
            status: 'extracting',
            progress: 30,
            currentStep: '提取内容...',
          });
          setUploadProgress((prev) => ({
            ...prev,
            [file.name]: { status: 'extracting', progress: 30, currentStep: '提取内容...' }
          }));

          const result = await response.json();

          if (result.success) {
            // 更新进度：提取完成，开始切分
            updateTask(taskId, {
              status: 'chunking',
              progress: 60,
              currentStep: '切分文档...',
            });
            setUploadProgress((prev) => ({
              ...prev,
              [file.name]: { status: 'chunking', progress: 60, currentStep: '切分文档...' }
            }));

            // 等待切分完成（轮询检查）
            await new Promise(resolve => setTimeout(resolve, 2000));

            // 更新进度：完成
            updateTask(taskId, {
              status: 'completed',
              progress: 100,
              currentStep: '完成',
            });
            setUploadProgress((prev) => ({
              ...prev,
              [file.name]: { status: 'success', progress: 100, currentStep: '完成' }
            }));

            // 构建成功消息
            let description = '文件已保存';
            if (result.data.extraction?.status === 'completed') {
              const pages = result.data.extraction.total_pages;
              const images = result.data.extraction.total_images;
              description = `已提取 ${pages} 页`;
              if (images > 0) {
                description += `，${images} 张图片`;
              }

              if (result.data.chunking?.status === 'completed') {
                const chunks = result.data.chunking.total_chunks;
                description += `，已切分为 ${chunks} 个块`;
              }
            }

            toast.success(`${file.name} 上传成功`, {
              description,
            });

            // 3秒后自动移除已完成的任务
            setTimeout(() => {
              removeTask(taskId);
            }, 3000);
          } else {
            updateTask(taskId, {
              status: 'error',
              progress: 0,
              currentStep: '上传失败',
              error: result.error?.message || '未知错误',
            });
            setUploadProgress((prev) => ({
              ...prev,
              [file.name]: { status: 'error', progress: 0, currentStep: '上传失败' }
            }));
            toast.error(`${file.name} 上传失败`, {
              description: result.error?.message || '未知错误',
            });
          }
        } catch (error: any) {
          if (error.name === 'AbortError') {
            updateTask(taskId, {
              status: 'error',
              progress: 0,
              currentStep: '已取消',
              error: '用户取消上传',
            });
            toast.info(`${file.name} 上传已取消`);
          } else {
            updateTask(taskId, {
              status: 'error',
              progress: 0,
              currentStep: '上传失败',
              error: error.message || '网络错误',
            });
            setUploadProgress((prev) => ({
              ...prev,
              [file.name]: { status: 'error', progress: 0, currentStep: '上传失败' }
            }));
          toast.error(`${file.name} 上传失败`, {
            description: error instanceof Error ? error.message : '网络错误',
            });
          }
        }

        // 计算预计时间（基于已完成的文件）
        if (fileIndex < files.length - 1) {
          const elapsed = Date.now() - fileStartTime;
          const avgTimePerFile = elapsed / (fileIndex + 1);
          const remainingFiles = files.length - fileIndex - 1;
          const estimatedSeconds = Math.ceil((avgTimePerFile * remainingFiles) / 1000);
          
          // 更新所有进行中任务的预计时间
          files.slice(fileIndex + 1).forEach((f) => {
            if (uploadProgress[f.name]?.status === 'uploading' || !uploadProgress[f.name]) {
              setUploadProgress((prev) => ({
                ...prev,
                [f.name]: {
                  ...(prev[f.name] || { status: 'uploading', progress: 0, currentStep: '等待上传...' }),
                  estimatedTime: estimatedSeconds,
                }
              }));
            }
          });
        }
      }

      // 所有文件上传完成后，调用父组件的回调
      onUpload(files, selectedKB, config);

      // 如果对话框仍然打开，延迟关闭
      if (isOpen) {
      setTimeout(() => {
        onClose();
          setFiles([]);
          setUploadProgress({});
          setUploading(false);
          setAllowBackground(false);
        }, 1500);
      } else {
        // 如果已经关闭，只清理状态
        setFiles([]);
        setUploadProgress({});
        setUploading(false);
        setAllowBackground(false);
      }

    } catch (error) {
      toast.error('上传过程中发生错误', {
        description: error instanceof Error ? error.message : '请稍后重试',
      });
      setUploading(false);
      setAllowBackground(false);
    }
  };

  // 处理关闭按钮：如果允许后台运行，只关闭对话框
  const handleClose = () => {
    if (uploading && allowBackground) {
      // 允许后台上传，只关闭对话框，不清理状态
      onClose();
      toast.info('上传任务将在后台继续', {
        description: '你可以在主页面查看上传进度',
      });
    } else if (uploading) {
      // 询问是否取消上传
      if (window.confirm('上传正在进行中，确定要取消吗？')) {
        uploadAbortController.current?.abort();
        setUploading(false);
        setAllowBackground(false);
        // 清理所有任务
        Object.keys(uploadProgress).forEach(fileName => {
          const task = tasks.find((t) => t.fileName === fileName);
          if (task) removeTask(task.id);
        });
        onClose();
        setFiles([]);
        setUploadProgress({});
      }
    } else {
      // 正常关闭
      onClose();
      setFiles([]);
      setUploadProgress({});
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/60 backdrop-blur-sm"
        />

        {/* Dialog */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          className="relative w-full max-w-3xl max-h-[90vh] overflow-hidden glass-strong rounded-2xl border border-[rgba(0,212,255,0.3)] shadow-[0_0_50px_rgba(0,212,255,0.3)]"
        >
          {/* Header */}
          <div className="flex items-center justify-between p-6 border-b border-[rgba(0,212,255,0.15)]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#00d4ff] to-[#0066ff] flex items-center justify-center">
                <Upload size={20} className="text-[#0a0e27]" />
              </div>
              <h2 className="text-xl text-[#e8eaed]">上传文档</h2>
            </div>
            <button
              onClick={handleClose}
              disabled={uploading && !allowBackground}
              className="w-8 h-8 rounded-lg hover:bg-[rgba(0,212,255,0.1)] transition-colors flex items-center justify-center text-[#94a3b8] hover:text-[#e8eaed] disabled:opacity-50 disabled:cursor-not-allowed"
              title={uploading && !allowBackground ? '上传中，点击取消' : '关闭'}
            >
              <X size={20} />
            </button>
          </div>

          {/* Content */}
          <div className="p-6 overflow-y-auto max-h-[calc(90vh-180px)]">
            <div className="space-y-6">
              {/* Knowledge Base Selection */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[#e8eaed] flex items-center gap-2">
                    <FileText size={16} />
                    选择知识库
                  </label>
                  <motion.button
                    onClick={() => setShowCreateKB(!showCreateKB)}
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    className="flex items-center gap-1 px-3 py-1.5 text-sm border border-[#00d4ff] text-[#00d4ff] rounded-lg hover:bg-[rgba(0,212,255,0.1)] transition-all"
                  >
                    <Plus size={14} />
                    新建知识库
                  </motion.button>
                </div>

                {/* Create KB Input */}
                <AnimatePresence>
                  {showCreateKB && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="flex gap-2 p-3 glass rounded-xl border border-[rgba(0,212,255,0.2)]">
                        <input
                          type="text"
                          value={newKBName}
                          onChange={(e) => setNewKBName(e.target.value)}
                          placeholder="输入知识库名称（支持中文）"
                          className="flex-1 px-3 py-2 glass-strong border border-[rgba(0,212,255,0.2)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#00d4ff] text-[#e8eaed] placeholder-[#94a3b8]"
                          onKeyDown={(e) => e.key === 'Enter' && handleCreateKB()}
                          autoFocus
                        />
                        <motion.button
                          onClick={handleCreateKB}
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          className="px-4 py-2 bg-gradient-to-r from-[#00d4ff] to-[#0066ff] text-[#0a0e27] rounded-lg hover:shadow-[0_0_20px_rgba(0,212,255,0.5)] transition-all"
                        >
                          创建
                        </motion.button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* KB List */}
                {loading ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 size={24} className="text-[#00d4ff] animate-spin" />
                  </div>
                ) : knowledgeBases.length === 0 ? (
                  <div className="text-center py-8 text-[#94a3b8]">
                    暂无知识库，请先创建一个
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3">
                    {knowledgeBases.map((kb) => (
                      <motion.button
                        key={kb.collection_id}
                        onClick={() => setSelectedKB(kb.collection_id)}
                        whileHover={{ scale: 1.02 }}
                        whileTap={{ scale: 0.98 }}
                        className={`p-4 rounded-xl border-2 transition-all text-left ${
                          selectedKB === kb.collection_id
                            ? 'border-[#00d4ff] bg-[rgba(0,212,255,0.1)]'
                            : 'border-[rgba(0,212,255,0.2)] glass hover:border-[rgba(0,212,255,0.4)]'
                        }`}
                      >
                        <div
                          className={`mb-1 truncate ${
                            selectedKB === kb.collection_id ? 'text-[#00d4ff]' : 'text-[#e8eaed]'
                          }`}
                          title={kb.collection_name}
                        >
                          {kb.collection_name}
                        </div>
                        <div className="text-xs text-[#94a3b8]">
                          {kb.total_documents} 文档 · {kb.total_chunks} chunks
                        </div>
                      </motion.button>
                    ))}
                  </div>
                )}
              </div>

              {/* File Upload Area */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[#e8eaed]">选择文件</label>
                  {files.length > 0 && (
                    <span className="text-sm text-[#00d4ff]">
                      已选择 {files.length} 个文件
                    </span>
                  )}
                </div>
                <div
                  onDrop={handleDrop}
                  onDragOver={(e) => e.preventDefault()}
                  onClick={() => {
                    const fileInput = document.getElementById('file-upload') as HTMLInputElement;
                    if (fileInput) {
                      fileInput.click();
                    }
                  }}
                  className="border-2 border-dashed border-[rgba(0,212,255,0.3)] rounded-xl p-8 text-center glass hover:border-[#00d4ff] transition-all cursor-pointer"
                >
                  <input
                    type="file"
                    multiple
                    onChange={handleFileSelect}
                    className="hidden"
                    id="file-upload"
                    accept=".pdf,.md,.docx,.jpg,.jpeg,.png"
                  />
                  <div className="cursor-pointer">
                    <Upload size={48} className="mx-auto mb-4 text-[#00d4ff]" />
                    <p className="text-[#e8eaed] mb-2">点击选择或拖拽文件到此处</p>
                    <p className="text-sm text-[#00d4ff] mb-1">✨ 支持批量上传多个 PDF 文件</p>
                    <p className="text-xs text-[#94a3b8]">按住 Ctrl/Cmd 可选择多个文件</p>
                  </div>
                </div>

                {/* Selected Files */}
                {files.length > 0 && (
                  <div className="space-y-2">
                    {files.map((file, index) => {
                      const progress = uploadProgress[file.name];
                      const status = progress?.status || '';
                      const progressValue = progress?.progress || 0;
                      const currentStep = progress?.currentStep || '';
                      const estimatedTime = progress?.estimatedTime;
                      
                      return (
                        <div
                          key={index}
                          className="p-3 glass rounded-lg border border-[rgba(0,212,255,0.2)] space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                              {status === 'uploading' || status === 'extracting' || status === 'chunking' ? (
                                <Loader2 size={16} className="text-[#00d4ff] animate-spin flex-shrink-0" />
                              ) : status === 'success' ? (
                                <CheckCircle size={16} className="text-[#00ff88] flex-shrink-0" />
                              ) : status === 'error' ? (
                                <AlertCircle size={16} className="text-[#ff3b5c] flex-shrink-0" />
                              ) : (
                                <FileText size={16} className="text-[#00d4ff] flex-shrink-0" />
                              )}
                              <div className="flex-1 min-w-0">
                                <div className="text-[#e8eaed] truncate">{file.name}</div>
                                <div className="flex items-center gap-2 text-xs text-[#94a3b8]">
                                  <span>{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                                  {currentStep && (
                                    <>
                                      <span>•</span>
                                      <span>{currentStep}</span>
                                    </>
                                  )}
                                  {estimatedTime && estimatedTime > 0 && (
                                    <>
                                      <span>•</span>
                                      <span className="flex items-center gap-1">
                                        <Clock size={12} />
                                        约 {Math.floor(estimatedTime / 60)}分{estimatedTime % 60}秒
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                          </div>
                          {!uploading && (
                            <button
                              onClick={() => setFiles(files.filter((_, i) => i !== index))}
                                className="text-[#94a3b8] hover:text-[#ff3b5c] transition-colors flex-shrink-0 ml-2"
                            >
                              <X size={16} />
                            </button>
                            )}
                          </div>
                          {/* Progress Bar */}
                          {(status === 'uploading' || status === 'extracting' || status === 'chunking') && (
                            <div className="w-full h-2 bg-[rgba(0,212,255,0.1)] rounded-full overflow-hidden">
                              <motion.div
                                className="h-full bg-gradient-to-r from-[#00d4ff] to-[#0066ff]"
                                initial={{ width: 0 }}
                                animate={{ width: `${progressValue}%` }}
                                transition={{ duration: 0.3 }}
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Advanced Settings Toggle */}
              <button
                onClick={() => setShowAdvanced(!showAdvanced)}
                className={`flex items-center gap-2 transition-colors ${
                  isV2
                    ? 'text-blue-600 hover:text-blue-700'
                    : 'text-[#00d4ff] hover:text-[#e8eaed]'
                }`}
              >
                <Settings size={16} />
                {showAdvanced ? '隐藏' : '显示'}高级配置
              </button>

              {/* Advanced Settings */}
              <AnimatePresence>
                {showAdvanced && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-6 overflow-hidden"
                  >
                    {/* Extraction Mode */}
                    <div className="space-y-3">
                      <label className={isV2 ? 'text-slate-700 font-medium' : 'text-[#e8eaed]'}>
                        提取模式
                        {isV2 && <span className="ml-2 text-xs text-blue-600">(OCR 2.0)</span>}
                      </label>
                      <div className={`grid ${extractionMethods.length === 2 ? 'grid-cols-2' : 'grid-cols-3'} gap-3`}>
                        {extractionMethods.map((method) => (
                          <button
                            key={method.id}
                            onClick={() => setConfig({ ...config, extractionMode: method.id })}
                            className={`p-4 rounded-xl border-2 transition-all text-left ${
                              isV2
                                ? config.extractionMode === method.id
                                  ? 'border-blue-500 bg-blue-50'
                                  : 'border-slate-200 bg-white hover:border-blue-300'
                                : config.extractionMode === method.id
                                  ? 'border-[#00d4ff] bg-[rgba(0,212,255,0.1)]'
                                  : 'border-[rgba(0,212,255,0.2)] glass'
                            }`}
                          >
                            <div className={
                              isV2
                                ? config.extractionMode === method.id ? 'text-blue-600 font-medium' : 'text-slate-700'
                                : config.extractionMode === method.id ? 'text-[#00d4ff]' : 'text-[#e8eaed]'
                            }>
                              {method.label}
                            </div>
                            <div className={`text-xs mt-1 ${isV2 ? 'text-slate-500' : 'text-[#94a3b8]'}`}>
                              {method.description}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Chunking Parameters */}
                    <div className="space-y-3">
                      <label className={isV2 ? 'text-slate-700 font-medium' : 'text-[#e8eaed]'}>切分参数</label>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className={`text-sm ${isV2 ? 'text-slate-600' : 'text-[#94a3b8]'}`}>Chunk Size</label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              value={config.chunkSize || ''}
                              onChange={(e) => setConfig({ ...config, chunkSize: parseInt(e.target.value) || 0 })}
                              className={`flex-1 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all ${
                                isV2
                                  ? 'bg-white border border-slate-200 text-slate-700 focus:ring-blue-500 focus:border-blue-500'
                                  : 'glass-strong border border-[rgba(0,212,255,0.2)] text-[#e8eaed] focus:ring-[#00d4ff]'
                              }`}
                            />
                            <span className={`px-3 py-2 rounded-lg text-sm ${isV2 ? 'bg-slate-100 text-slate-600' : 'glass text-[#94a3b8]'}`}>tokens</span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className={`text-sm ${isV2 ? 'text-slate-600' : 'text-[#94a3b8]'}`}>Overlap</label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              value={config.overlap || ''}
                              onChange={(e) => setConfig({ ...config, overlap: parseInt(e.target.value) || 0 })}
                              className={`flex-1 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all ${
                                isV2
                                  ? 'bg-white border border-slate-200 text-slate-700 focus:ring-blue-500 focus:border-blue-500'
                                  : 'glass-strong border border-[rgba(0,212,255,0.2)] text-[#e8eaed] focus:ring-[#00d4ff]'
                              }`}
                            />
                            <span className={`px-3 py-2 rounded-lg text-sm ${isV2 ? 'bg-slate-100 text-slate-600' : 'glass text-[#94a3b8]'}`}>tokens</span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className={`text-sm ${isV2 ? 'text-slate-600' : 'text-[#94a3b8]'}`}>Max Page Span</label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              value={config.maxPageSpan || ''}
                              onChange={(e) => setConfig({ ...config, maxPageSpan: parseInt(e.target.value) || 0 })}
                              className={`flex-1 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all ${
                                isV2
                                  ? 'bg-white border border-slate-200 text-slate-700 focus:ring-blue-500 focus:border-blue-500'
                                  : 'glass-strong border border-[rgba(0,212,255,0.2)] text-[#e8eaed] focus:ring-[#00d4ff]'
                              }`}
                            />
                            <span className={`px-3 py-2 rounded-lg text-sm ${isV2 ? 'bg-slate-100 text-slate-600' : 'glass text-[#94a3b8]'}`}>pages</span>
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className={`text-sm ${isV2 ? 'text-slate-600' : 'text-[#94a3b8]'}`}>Bridge Length</label>
                          <div className="flex gap-2">
                            <input
                              type="number"
                              value={config.bridgeLength || ''}
                              onChange={(e) => setConfig({ ...config, bridgeLength: parseInt(e.target.value) || 0 })}
                              className={`flex-1 px-3 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all ${
                                isV2
                                  ? 'bg-white border border-slate-200 text-slate-700 focus:ring-blue-500 focus:border-blue-500'
                                  : 'glass-strong border border-[rgba(0,212,255,0.2)] text-[#e8eaed] focus:ring-[#00d4ff]'
                              }`}
                            />
                            <span className={`px-3 py-2 rounded-lg text-sm ${isV2 ? 'bg-slate-100 text-slate-600' : 'glass text-[#94a3b8]'}`}>tokens</span>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className={`text-sm ${isV2 ? 'text-slate-600' : 'text-[#94a3b8]'}`}>切分方法</label>
                        <select
                          value={config.chunkingMethod}
                          onChange={(e) => setConfig({ ...config, chunkingMethod: e.target.value })}
                          className={`w-full px-3 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all ${
                            isV2 
                              ? 'bg-white border border-slate-200 text-slate-700 focus:ring-blue-500 focus:border-blue-500' 
                              : 'glass-strong border border-[rgba(0,212,255,0.2)] text-[#e8eaed] bg-[rgba(15,18,53,0.6)] focus:ring-[#00d4ff]'
                          }`}
                        >
                          {isV2 ? (
                            <>
                              <option value="ocr_aware">OCR感知切分</option>
                              <option value="layout_based">版面感知切分</option>
                            </>
                          ) : (
                            <>
                              <option value="header_recursive">递归标题分割</option>
                              <option value="markdown_only">自定义Markdown分割</option>
                            </>
                          )}
                        </select>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Warning */}
              {!selectedKB && files.length > 0 && (
                <div className="flex items-center gap-2 p-3 glass rounded-lg border border-[rgba(255,184,0,0.3)] bg-[rgba(255,184,0,0.05)]">
                  <AlertCircle size={16} className="text-[#ffb800]" />
                  <span className="text-sm text-[#ffb800]">请先选择一个知识库</span>
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="p-6 border-t border-[rgba(0,212,255,0.15)] space-y-3">
            {/* Progress Info */}
            {uploading && (
              <div className="space-y-2">
                {(() => {
                  const totalFiles = files.length;
                  const completedFiles = Object.values(uploadProgress).filter(p => p.status === 'success' || p.status === 'error').length;
                  const overallProgress = totalFiles > 0 ? Math.round((completedFiles / totalFiles) * 100) : 0;
                  const activeTasks = Object.values(uploadProgress).filter(p => 
                    p.status === 'uploading' || p.status === 'extracting' || p.status === 'chunking'
                  );
                  const maxEstimatedTime = Math.max(...activeTasks.map(t => t.estimatedTime || 0), 0);
                  
                  return (
                    <>
                      <div className="flex items-center justify-between text-sm text-[#94a3b8]">
                        <span>总体进度: {completedFiles}/{totalFiles} 文件</span>
                        {maxEstimatedTime > 0 && (
                          <span className="flex items-center gap-1">
                            <Clock size={14} />
                            预计剩余: {Math.floor(maxEstimatedTime / 60)}分{maxEstimatedTime % 60}秒
                          </span>
                        )}
                      </div>
                      <div className="w-full h-2 bg-[rgba(0,212,255,0.1)] rounded-full overflow-hidden">
                        <motion.div
                          className="h-full bg-gradient-to-r from-[#00d4ff] to-[#0066ff]"
                          initial={{ width: 0 }}
                          animate={{ width: `${overallProgress}%` }}
                          transition={{ duration: 0.3 }}
                        />
                      </div>
                    </>
                  );
                })()}
              </div>
            )}
            
            <div className="flex items-center justify-end gap-3">
            <motion.button
                onClick={handleClose}
                disabled={uploading && !allowBackground}
                whileHover={!uploading || allowBackground ? { scale: 1.05 } : {}}
                whileTap={!uploading || allowBackground ? { scale: 0.95 } : {}}
                className={`px-6 py-3 glass border border-[rgba(0,212,255,0.2)] rounded-xl transition-all text-[#e8eaed] ${
                  uploading && !allowBackground 
                    ? 'opacity-50 cursor-not-allowed' 
                    : 'hover:bg-[rgba(0,212,255,0.05)]'
                }`}
              >
                {uploading && allowBackground ? '后台运行' : '取消'}
            </motion.button>
            <motion.button
              onClick={handleSubmit}
              disabled={!selectedKB || files.length === 0 || uploading}
              whileHover={selectedKB && files.length > 0 && !uploading ? { scale: 1.05 } : {}}
              whileTap={selectedKB && files.length > 0 && !uploading ? { scale: 0.95 } : {}}
              className={`px-6 py-3 rounded-xl transition-all relative overflow-hidden group flex items-center gap-2 ${
                selectedKB && files.length > 0 && !uploading
                  ? 'bg-gradient-to-r from-[#00d4ff] to-[#0066ff] text-[#0a0e27] hover:shadow-[0_0_30px_rgba(0,212,255,0.6)]'
                  : 'bg-[rgba(0,212,255,0.2)] text-[#94a3b8] cursor-not-allowed'
              }`}
            >
              {selectedKB && files.length > 0 && !uploading && (
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white to-transparent opacity-0 group-hover:opacity-20 shimmer" />
              )}
              {uploading && <Loader2 size={16} className="animate-spin" />}
              <span className="relative z-10">
                {uploading ? '上传中...' : `上传 (${files.length})`}
              </span>
            </motion.button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}

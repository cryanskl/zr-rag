import { Search, Plus, Trash2, Database, Edit2 } from 'lucide-react';
import { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { ConfirmDialog } from './ConfirmDialog';
import { Toast } from './Toast';
import { config } from '../src/config';
import { useUploadTasks } from '../src/context/UploadTaskContext';

interface KnowledgeBaseProps {
  onViewDetail: (collectionId: string) => void;
  isV2?: boolean;
}

interface KnowledgeBaseData {
  id: number;
  collection_id: string;  // Milvus collection ID
  name: string;  // 显示名称（中文）
  icon: string;
  iconBg: string;
  documents: number;
  chunks: number | string;
  updated: string;
  storageUsed: number;
}

export function KnowledgeBase({ onViewDetail, isV2 = false }: KnowledgeBaseProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseData[]>([]);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newKbName, setNewKbName] = useState('');
  const [loading, setLoading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<{ show: boolean; id: string; name: string }>({
    show: false,
    id: '',
    name: '',
  });
  const [renameDialog, setRenameDialog] = useState<{ show: boolean; id: string; name: string }>({
    show: false,
    id: '',
    name: '',
  });
  const [renameKbName, setRenameKbName] = useState('');
  const [toast, setToast] = useState<{ show: boolean; message: string; type: 'success' | 'error' | 'info' | 'warning' }>({
    show: false,
    message: '',
    type: 'info',
  });

  const { tasks } = useUploadTasks();
  
  // 从Milvus API获取知识库列表
  useEffect(() => {
    fetchKnowledgeBases();
  }, [isV2]);  // ✅ 添加 isV2 依赖，版本切换时重新获取

  // 监听上传任务完成，静默更新知识库列表（不显示loading）
  useEffect(() => {
    const completedTasks = tasks.filter(t => t.status === 'completed');
    if (completedTasks.length > 0) {
      // 静默刷新（不显示loading，使用详细模式获取准确的文档数）
      fetchKnowledgeBases(true, true); // 强制详细模式，静默更新
      const timer1 = setTimeout(() => fetchKnowledgeBases(true, true), 2000);
      const timer2 = setTimeout(() => fetchKnowledgeBases(true, true), 5000);
      return () => {
        clearTimeout(timer1);
        clearTimeout(timer2);
      };
    }
  }, [tasks]);

  // 移除定期刷新，只在需要时更新（上传完成后）

  const fetchKnowledgeBases = async (forceDetailed: boolean = false, silent: boolean = false) => {
    if (!silent) {
      setLoading(true);
    }
    try {
      // 如果需要详细统计（文档数），使用 quick=false
      const url = forceDetailed 
        ? `${config.milvusApiUrl}/stats/all?quick=false`
        : `${config.milvusApiUrl}/stats/all`;
      const response = await fetch(url);
      const result = await response.json();

      if (result.status === 'success') {
        const collections = result.data.collections || [];

        // ✅ 根据版本过滤知识库
        // V1模式：只显示不带 _v2 后缀的Collection
        // V2模式：只显示带 _v2 后缀的Collection
        const filteredCollections = collections.filter((col: any) => {
          // 修复：检查 collection_name 而不是 collection_id
          // 因为后端生成的 collection_id 格式是 kb_{timestamp}，不包含 _v2
          // 但 collection_name 是用户输入的 display_name，包含 _v2
          const collectionName = col.collection_name || '';
          const isV2Collection = collectionName.endsWith('_v2');
          
          if (isV2) {
            // V2模式：只显示带 _v2 后缀的
            return isV2Collection;
          } else {
            // V1模式：只显示不带 _v2 后缀的
            return !isV2Collection;
          }
        });

        // 图标映射
        const icons = ['📘', '📗', '📙', '📕', '📔', '📓'];
        const iconBgs = ['bg-blue-100', 'bg-green-100', 'bg-orange-100', 'bg-red-100', 'bg-purple-100', 'bg-pink-100'];

        const kbData = filteredCollections.map((col: any, index: number) => {
          // 格式化更新时间
          let updated = '未知';
          if (col.last_updated) {
            const date = new Date(col.last_updated);
            const now = new Date();
            const diffMs = now.getTime() - date.getTime();
            const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
            const diffDays = Math.floor(diffHours / 24);

            if (diffHours < 1) {
              updated = '刚刚';
            } else if (diffHours < 24) {
              updated = `${diffHours}小时前`;
            } else if (diffDays < 7) {
              updated = `${diffDays}天前`;
            } else {
              updated = date.toLocaleDateString('zh-CN');
            }
          }

          // ✅ V2模式：显示名称去掉 _v2 后缀，让用户看到更友好的名称
          let displayName = col.collection_name;
          if (isV2 && displayName.endsWith('_v2')) {
            displayName = displayName.slice(0, -3);  // 去掉 "_v2"
          }

          return {
            id: index + 1,
            collection_id: col.collection_id,  // Milvus内部ID（保留原始ID，包含_v2）
            name: displayName,  // 显示名称（去掉_v2后缀）
            icon: icons[index % icons.length],
            iconBg: iconBgs[index % iconBgs.length],
            documents: col.total_documents >= 0 ? col.total_documents : 0,  // -1 表示快速模式未计算
            chunks: col.total_chunks >= 0 ? col.total_chunks : '...',  // 显示加载中
            updated: updated,
            storageUsed: Math.min(95, Math.floor((col.total_chunks || 0) / 100)), // 简单的存储使用率估算
          };
        });

        setKnowledgeBases(kbData);
      }
    } catch (error) {
      console.error('获取知识库列表失败:', error);
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  const showToast = (message: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    setToast({ show: true, message, type });
  };

  // 检查知识库名称是否已存在
  const isNameDuplicate = (name: string): boolean => {
    if (!name.trim()) return false;
    const actualName = isV2 ? `${name}_v2` : name;
    return knowledgeBases.some(kb => {
      // 需要检查原始名称（包含 _v2 后缀）
      const kbOriginalName = isV2 ? `${kb.name}_v2` : kb.name;
      return kbOriginalName.toLowerCase() === actualName.toLowerCase();
    });
  };

  const handleCreateKB = async () => {
    if (!newKbName.trim()) {
      showToast('请输入知识库名称', 'warning');
      return;
    }

    // 前端重名检查
    if (isNameDuplicate(newKbName)) {
      showToast(`知识库名称 "${newKbName}" 已存在，请使用其他名称`, 'warning');
      return;
    }

    try {
      // ✅ V2模式：自动添加 _v2 后缀
      const actualKbName = isV2 ? `${newKbName}_v2` : newKbName;
      
      const response = await fetch(`${config.milvusApiUrl}/knowledge_base/create?display_name=${encodeURIComponent(actualKbName)}`, {
        method: 'POST',
      });
      const result = await response.json();

      if (result.status === 'success') {
        showToast(result.message, 'success');
        setShowCreateDialog(false);
        setNewKbName('');
        // 刷新列表
        fetchKnowledgeBases();
      } else {
        showToast(result.message || '创建知识库失败', 'error');
      }
    } catch (error) {
      console.error('创建知识库失败:', error);
      showToast('创建知识库失败: ' + (error instanceof Error ? error.message : String(error)), 'error');
    }
  };

  const confirmDelete = (collectionId: string, displayName: string) => {
    setDeleteConfirm({ show: true, id: collectionId, name: displayName });
  };

  const handleRenameClick = (id: string, name: string) => {
    setRenameDialog({ show: true, id, name });
    setRenameKbName(name);
  };

  const handleRenameKB = async () => {
    if (!renameKbName.trim()) {
      showToast('请输入知识库名称', 'warning');
      return;
    }

    // 检查是否与当前名称相同
    if (renameKbName.trim() === renameDialog.name) {
      setRenameDialog({ show: false, id: '', name: '' });
      setRenameKbName('');
      return;
    }

    // 前端重名检查（排除当前知识库）
    const isDuplicate = knowledgeBases.some(kb => {
      if (kb.collection_id === renameDialog.id) return false; // 排除自己
      const actualName = isV2 ? `${renameKbName}_v2` : renameKbName;
      const kbOriginalName = isV2 ? `${kb.name}_v2` : kb.name;
      return kbOriginalName.toLowerCase() === actualName.toLowerCase();
    });

    if (isDuplicate) {
      showToast(`知识库名称 "${renameKbName}" 已存在，请使用其他名称`, 'warning');
      return;
    }

    try {
      // ✅ V2模式：自动添加 _v2 后缀
      const actualKbName = isV2 ? `${renameKbName.trim()}_v2` : renameKbName.trim();
      
      const response = await fetch(`${config.milvusApiUrl}/knowledge_base/rename`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection_id: renameDialog.id,
          new_display_name: actualKbName,
        }),
      });
      const result = await response.json();

      if (result.status === 'success') {
        showToast(result.message, 'success');
        setRenameDialog({ show: false, id: '', name: '' });
        setRenameKbName('');
        // 刷新列表
        fetchKnowledgeBases();
      } else {
        showToast(result.message || '重命名失败', 'error');
      }
    } catch (error) {
      console.error('重命名知识库失败:', error);
      showToast('重命名知识库失败', 'error');
    }
  };

  const handleDeleteKB = async () => {
    try {
      const response = await fetch(`${config.milvusApiUrl}/knowledge_base/delete`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ collection_id: deleteConfirm.id }),
      });
      const result = await response.json();

      if (result.status === 'success') {
        showToast(result.message, 'success');
        // 刷新列表
        fetchKnowledgeBases();
      } else {
        showToast(result.message || '删除知识库失败', 'error');
      }
    } catch (error) {
      console.error('删除知识库失败:', error);
      showToast('删除知识库失败', 'error');
    }
  };

  // 过滤知识库
  const filteredKBs = knowledgeBases.filter(kb =>
    kb.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <motion.div
        className="flex items-center justify-between mb-1"
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
      >
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-lg bg-gradient-to-br from-[#a67c52] to-[#8b7355] flex items-center justify-center shadow-md">
            <Database size={26} className="text-white" />
          </div>
          <h2 className="text-3xl font-serif font-semibold text-[#3d3028]">知识库管理</h2>
        </div>
        <motion.button
          onClick={() => setShowCreateDialog(true)}
          className="px-6 py-2.5 bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white rounded-lg hover:shadow-lg transition-all flex items-center gap-2 font-medium"
          whileHover={{ scale: 1.02, y: -1 }}
          whileTap={{ scale: 0.98 }}
        >
          <Plus size={18} />
          <span>新建知识库</span>
        </motion.button>
      </motion.div>

      {/* Stats Summary */}
      {!loading && knowledgeBases.length > 0 && (
        <motion.div
          className="flex items-center gap-8 glass rounded-lg p-5 border border-[rgba(139,115,85,0.12)]"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
        >
          <div className="flex items-center gap-2">
            <span className="text-[#8b7963] text-sm font-medium">总计:</span>
            <span className="text-[#3d3028] font-semibold">{knowledgeBases.length} 个知识库</span>
          </div>
          <div className="w-px h-5 bg-[rgba(139,115,85,0.15)]" />
          <div className="flex items-center gap-2">
            <span className="text-[#8b7963] text-sm font-medium">文档:</span>
            <span className="text-[#a67c52] font-semibold">
              {knowledgeBases.reduce((sum, kb) => sum + kb.documents, 0)} 个
            </span>
          </div>
          <div className="w-px h-5 bg-[rgba(139,115,85,0.15)]" />
          <div className="flex items-center gap-2">
            <span className="text-[#8b7963] text-sm font-medium">Chunks:</span>
            <span className="text-[#6b9080] font-semibold">
              {knowledgeBases.reduce((sum, kb) => sum + (typeof kb.chunks === 'number' ? kb.chunks : 0), 0)} 个
            </span>
          </div>
        </motion.div>
      )}

      {/* Search Bar */}
      <motion.div
        className="relative"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-[#a67c52]" size={20} />
        <input
          type="text"
          placeholder="搜索知识库..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full h-12 pl-12 pr-4 glass-strong rounded-lg border border-[rgba(139,115,85,0.15)] focus:outline-none focus:ring-2 focus:ring-[#a67c52] focus:border-[#a67c52] text-[#3d3028] placeholder-[#8b7963] transition-all duration-300"
        />
      </motion.div>

      {/* Loading State */}
      {loading && (
        <div className="text-center text-[#8b7963] py-16">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-[#a67c52]"></div>
          <p className="mt-4 font-medium">加载中...</p>
        </div>
      )}

      {/* Empty State */}
      {!loading && filteredKBs.length === 0 && (
        <div className="text-center text-[#8b7963] py-16">
          <Database size={56} className="mx-auto mb-4 opacity-40 text-[#a67c52]" />
          <p className="text-lg font-medium">暂无知识库</p>
        </div>
      )}

      {/* Knowledge Base Cards */}
      <div className="space-y-4">
        {!loading && filteredKBs.map((kb, index) => (
          <motion.div
            key={kb.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 + index * 0.08 }}
            whileHover={{ y: -3, transition: { duration: 0.2 } }}
            className="glass gradient-border paper-texture rounded-lg p-6 hover:shadow-lg transition-all group relative"
          >
            <div className="flex items-start gap-5 relative z-10">
              {/* Icon */}
              <div className={`w-16 h-16 rounded-lg bg-gradient-to-br ${kb.iconBg === 'bg-blue-100' ? 'from-[#a67c52] to-[#8b7355]' : kb.iconBg === 'bg-green-100' ? 'from-[#6b9080] to-[#588a76]' : 'from-[#d4a574] to-[#b89968]'} flex items-center justify-center text-3xl flex-shrink-0 shadow-md group-hover:scale-105 transition-transform duration-300`}>
                {kb.icon}
              </div>

              {/* Content */}
              <div className="flex-1">
                <h3 className="text-xl font-serif font-semibold mb-3 text-[#3d3028] group-hover:text-[#a67c52] transition-colors">{kb.name}</h3>

                <div className="text-[#8b7963] mb-4 text-sm flex items-center gap-3 font-medium">
                  <span className="px-3 py-1.5 rounded-md bg-[rgba(166,124,82,0.08)] text-[#a67c52] border border-[rgba(166,124,82,0.15)]">
                    {kb.documents}个文档
                  </span>
                  <span className="px-3 py-1.5 rounded-md bg-[rgba(107,144,128,0.08)] text-[#6b9080] border border-[rgba(107,144,128,0.15)]">
                    {kb.chunks} chunks
                  </span>
                  <span className="text-[#8b7963]">更新: {kb.updated}</span>
                </div>

                {/* Progress Bar */}
                <div className="mb-4">
                  <div className="flex items-center justify-between text-xs text-[#8b7963] mb-2 font-medium">
                    <span>存储使用</span>
                    <span className="text-[#a67c52] font-semibold">{kb.storageUsed}%</span>
                  </div>
                  <div className="h-2 bg-[rgba(235,231,221,0.6)] rounded-full overflow-hidden border border-[rgba(139,115,85,0.12)]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${kb.storageUsed}%` }}
                      transition={{ duration: 1, delay: 0.5 + index * 0.08 }}
                      className="h-full bg-gradient-to-r from-[#a67c52] to-[#8b7355] rounded-full"
                    />
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex gap-2.5">
                <motion.button
                  onClick={() => onViewDetail(kb.collection_id)}
                  whileHover={{ scale: 1.02, y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  className="px-5 py-2 bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white rounded-lg hover:shadow-md transition-all font-medium"
                >
                  进入
                </motion.button>
                <motion.button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRenameClick(kb.collection_id, kb.name);
                  }}
                  whileHover={{ scale: 1.02, y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  className="px-3.5 py-2 border border-[#a67c52] text-[#a67c52] rounded-lg hover:bg-[rgba(166,124,82,0.08)] transition-all"
                  title="重命名"
                >
                  <Edit2 size={18} />
                </motion.button>
                <motion.button
                  onClick={(e) => {
                    e.stopPropagation();
                    confirmDelete(kb.collection_id, kb.name);
                  }}
                  whileHover={{ scale: 1.02, y: -1 }}
                  whileTap={{ scale: 0.98 }}
                  className="px-3.5 py-2 border border-[#b85c4c] text-[#b85c4c] rounded-lg hover:bg-[rgba(184,92,76,0.08)] transition-all"
                  title="删除"
                >
                  <Trash2 size={18} />
                </motion.button>
              </div>
            </div>
          </motion.div>
        ))}
      </div>

      {/* Rename Knowledge Base Dialog */}
      {renameDialog.show && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(61,48,40,0.4)] backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="glass gradient-border rounded-lg p-8 w-full max-w-md mx-4 relative shadow-xl"
          >
            <div className="relative z-10">
              <h3 className="text-2xl font-serif font-semibold mb-6 text-[#3d3028]">重命名知识库</h3>

              <div className="mb-6">
                <label className="block text-[#8b7963] mb-2 font-medium">知识库名称</label>
                <input
                  type="text"
                  value={renameKbName}
                  onChange={(e) => setRenameKbName(e.target.value)}
                  placeholder="请输入新的知识库名称"
                  className={`w-full px-4 py-3 glass-strong rounded-lg border focus:outline-none focus:ring-2 text-[#3d3028] placeholder-[#8b7963] transition-all ${
                    knowledgeBases.some(kb =>
                      kb.collection_id !== renameDialog.id &&
                      (isV2 ? `${kb.name}_v2` : kb.name).toLowerCase() === (isV2 ? `${renameKbName}_v2` : renameKbName).toLowerCase()
                    )
                      ? 'border-[#b85c4c] focus:ring-[#b85c4c] focus:border-[#b85c4c]'
                      : 'border-[rgba(139,115,85,0.15)] focus:ring-[#a67c52] focus:border-[#a67c52]'
                  }`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && renameKbName.trim() && renameKbName.trim() !== renameDialog.name) {
                      handleRenameKB();
                    } else if (e.key === 'Escape') {
                      setRenameDialog({ show: false, id: '', name: '' });
                      setRenameKbName('');
                    }
                  }}
                  autoFocus
                />
                {knowledgeBases.some(kb =>
                  kb.collection_id !== renameDialog.id &&
                  (isV2 ? `${kb.name}_v2` : kb.name).toLowerCase() === (isV2 ? `${renameKbName}_v2` : renameKbName).toLowerCase()
                ) && (
                  <p className="mt-2 text-sm text-[#b85c4c] flex items-center gap-1 font-medium">
                    ⚠️ 该名称已存在，请使用其他名称
                  </p>
                )}
              </div>

              <div className="flex gap-3">
                <motion.button
                  onClick={handleRenameKB}
                  disabled={!renameKbName.trim() || renameKbName.trim() === renameDialog.name || knowledgeBases.some(kb =>
                    kb.collection_id !== renameDialog.id &&
                    (isV2 ? `${kb.name}_v2` : kb.name).toLowerCase() === (isV2 ? `${renameKbName}_v2` : renameKbName).toLowerCase()
                  )}
                  whileHover={{ scale: (!renameKbName.trim() || renameKbName.trim() === renameDialog.name) ? 1 : 1.02 }}
                  whileTap={{ scale: (!renameKbName.trim() || renameKbName.trim() === renameDialog.name) ? 1 : 0.98 }}
                  className={`flex-1 px-6 py-2.5 rounded-lg transition-all font-medium ${
                    !renameKbName.trim() || renameKbName.trim() === renameDialog.name || knowledgeBases.some(kb =>
                      kb.collection_id !== renameDialog.id &&
                      (isV2 ? `${kb.name}_v2` : kb.name).toLowerCase() === (isV2 ? `${renameKbName}_v2` : renameKbName).toLowerCase()
                    )
                      ? 'bg-[rgba(139,121,99,0.2)] text-[#8b7963] cursor-not-allowed'
                      : 'bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white hover:shadow-md'
                  }`}
                >
                  重命名
                </motion.button>
                <motion.button
                  onClick={() => {
                    setRenameDialog({ show: false, id: '', name: '' });
                    setRenameKbName('');
                  }}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="flex-1 px-6 py-2.5 border border-[#a67c52] text-[#a67c52] rounded-lg hover:bg-[rgba(166,124,82,0.08)] transition-all font-medium"
                >
                  取消
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Create Knowledge Base Dialog */}
      {showCreateDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(61,48,40,0.4)] backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ duration: 0.3, ease: 'easeOut' }}
            className="glass gradient-border rounded-lg p-8 w-full max-w-md mx-4 relative shadow-xl"
          >
            <div className="relative z-10">
              <h3 className="text-2xl font-serif font-semibold mb-6 text-[#3d3028]">新建知识库</h3>

              <div className="mb-6">
                <label className="block text-[#8b7963] mb-2 font-medium">知识库名称</label>
                <input
                  type="text"
                  value={newKbName}
                  onChange={(e) => setNewKbName(e.target.value)}
                  placeholder="请输入知识库名称（支持中文）"
                  className={`w-full px-4 py-3 glass-strong rounded-lg border focus:outline-none focus:ring-2 text-[#3d3028] placeholder-[#8b7963] transition-all ${
                    isNameDuplicate(newKbName)
                      ? 'border-[#b85c4c] focus:ring-[#b85c4c] focus:border-[#b85c4c]'
                      : 'border-[rgba(139,115,85,0.15)] focus:ring-[#a67c52] focus:border-[#a67c52]'
                  }`}
                  onKeyDown={(e) => e.key === 'Enter' && !isNameDuplicate(newKbName) && handleCreateKB()}
                  autoFocus
                />
                {isNameDuplicate(newKbName) && (
                  <p className="mt-2 text-sm text-[#b85c4c] flex items-center gap-1 font-medium">
                    ⚠️ 该名称已存在，请使用其他名称
                  </p>
                )}
              </div>

              <div className="flex gap-3">
                <motion.button
                  onClick={handleCreateKB}
                  disabled={!newKbName.trim() || isNameDuplicate(newKbName)}
                  whileHover={{ scale: (!newKbName.trim() || isNameDuplicate(newKbName)) ? 1 : 1.02 }}
                  whileTap={{ scale: (!newKbName.trim() || isNameDuplicate(newKbName)) ? 1 : 0.98 }}
                  className={`flex-1 px-6 py-2.5 rounded-lg transition-all font-medium ${
                    !newKbName.trim() || isNameDuplicate(newKbName)
                      ? 'bg-[rgba(139,121,99,0.2)] text-[#8b7963] cursor-not-allowed'
                      : 'bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white hover:shadow-md'
                  }`}
                >
                  创建
                </motion.button>
                <motion.button
                  onClick={() => {
                    setShowCreateDialog(false);
                    setNewKbName('');
                  }}
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.98 }}
                  className="flex-1 px-6 py-2.5 border border-[#a67c52] text-[#a67c52] rounded-lg hover:bg-[rgba(166,124,82,0.08)] transition-all font-medium"
                >
                  取消
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={deleteConfirm.show}
        onClose={() => setDeleteConfirm({ show: false, id: '', name: '' })}
        onConfirm={handleDeleteKB}
        title="确认删除知识库"
        message={`确定要删除知识库 "${deleteConfirm.name}" 吗？\n此操作不可恢复！`}
        type="warning"
        confirmText="删除"
        cancelText="取消"
      />

      {/* Toast Notification */}
      <Toast
        isOpen={toast.show}
        onClose={() => setToast({ ...toast, show: false })}
        message={toast.message}
        type={toast.type}
        duration={3000}
      />
    </div>
  );
}

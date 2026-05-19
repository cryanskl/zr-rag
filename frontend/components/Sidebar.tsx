import { Home, Database, MessageSquare, Search, Settings, Zap, Sparkles, ChevronLeft, ChevronRight, FileEdit } from 'lucide-react';
import { motion } from 'motion/react';
import { useState, useEffect } from 'react';

interface SidebarProps {
  activeView: string;
  onNavigate: (view: string) => void;
  isV2?: boolean;
  onToggleVersion?: () => void;
  onCollapseChange?: (collapsed: boolean) => void;
}

export function Sidebar({ activeView, onNavigate, isV2 = false, onToggleVersion, onCollapseChange }: SidebarProps) {
  // 从 localStorage 读取收缩状态，默认展开
  const [isCollapsed, setIsCollapsed] = useState(() => {
    const saved = localStorage.getItem('sidebar_collapsed');
    return saved === 'true';
  });

  // 通知父组件状态变化
  useEffect(() => {
    onCollapseChange?.(isCollapsed);
    localStorage.setItem('sidebar_collapsed', String(isCollapsed));
  }, [isCollapsed, onCollapseChange]);

  const toggleCollapse = () => {
    setIsCollapsed(!isCollapsed);
  };
  const menuItems = [
    { id: 'dashboard', label: '仪表盘', icon: Home, disabled: false },
    { id: 'knowledge', label: '知识库管理', icon: Database, disabled: false },
    { id: 'chat', label: '对话', icon: MessageSquare, disabled: false },
    { id: 'paper-writing', label: '论文辅助写作', icon: FileEdit, disabled: false },
    { id: 'retrieval', label: '检索测试', icon: Search, disabled: true, badge: '待开发' },
    { id: 'settings', label: '设置', icon: Settings, disabled: false, badge: '待优化' },
  ];

  return (
    <motion.div
      className="h-screen glass-strong fixed left-0 top-0 flex flex-col z-50 border-r border-[rgba(139,115,85,0.15)] shadow-lg"
      initial={false}
      animate={{ width: isCollapsed ? '80px' : '260px' }}
      transition={{ duration: 0.3, ease: 'easeInOut' }}
    >
      {/* Logo/Brand */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-[rgba(139,115,85,0.15)]">
        <motion.div
          className="flex items-center gap-2 min-w-0"
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5 }}
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#a67c52] to-[#8b7355] flex items-center justify-center flex-shrink-0 shadow-md">
            <Zap size={18} className="text-white" />
          </div>
          <motion.h1
            className="text-gradient whitespace-nowrap font-medium"
            initial={false}
            animate={{ opacity: isCollapsed ? 0 : 1, width: isCollapsed ? 0 : 'auto' }}
            transition={{ duration: 0.2 }}
            style={{ overflow: 'hidden' }}
          >
            积元科技等离子体RAG知识库
          </motion.h1>
        </motion.div>

        {/* 版本切换按钮和收缩按钮 */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {onToggleVersion && !isCollapsed && (
            <motion.button
              onClick={onToggleVersion}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs font-semibold bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white hover:shadow-md transition-all"
              title="点击切换 2.0 版本"
              initial={false}
              animate={{ opacity: isCollapsed ? 0 : 1, scale: isCollapsed ? 0.8 : 1 }}
              transition={{ duration: 0.2 }}
            >
              <Sparkles size={10} />
              <span>{isV2 ? '2.0' : '1.0'}</span>
            </motion.button>
          )}

          {/* 收缩/展开按钮 */}
          <motion.button
            onClick={toggleCollapse}
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#a67c52] hover:bg-[rgba(166,124,82,0.1)] transition-all"
            title={isCollapsed ? '展开侧边栏' : '收缩侧边栏'}
          >
            {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </motion.button>
        </div>
      </div>

      {/* Navigation Menu */}
      <nav className="flex-1 px-2 py-6 space-y-1">
        {menuItems.map((item, index) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          const isDisabled = item.disabled;

          return (
            <motion.button
              key={item.id}
              onClick={() => !isDisabled && onNavigate(item.id)}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, delay: index * 0.1 }}
              disabled={isDisabled}
              className={`w-full flex items-center ${isCollapsed ? 'justify-center' : 'justify-between'} gap-3 px-3 py-2.5 rounded-lg transition-all duration-300 group relative font-medium ${
                isDisabled
                  ? 'text-[#8b7963] opacity-50 cursor-not-allowed'
                  : isActive
                  ? 'bg-gradient-to-r from-[#a67c52] to-[#8b7355] text-white shadow-md'
                  : 'text-[#3d3028] hover:bg-[rgba(166,124,82,0.1)]'
              }`}
              title={isCollapsed ? item.label : undefined}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon size={20} className={`flex-shrink-0 ${isDisabled ? 'text-[#8b7963]' : isActive ? 'text-white' : 'group-hover:text-[#a67c52]'} transition-colors`} />
                <motion.span
                  initial={false}
                  animate={{ opacity: isCollapsed ? 0 : 1, width: isCollapsed ? 0 : 'auto' }}
                  transition={{ duration: 0.2 }}
                  style={{ overflow: 'hidden', whiteSpace: 'nowrap' }}
                >
                  {item.label}
                </motion.span>
              </div>
              {item.badge && !isCollapsed && (
                <motion.span
                  className="px-2 py-0.5 text-xs bg-[rgba(212,165,116,0.15)] text-[#d4a574] rounded-full border border-[rgba(212,165,116,0.3)] flex-shrink-0 font-semibold"
                  initial={false}
                  animate={{ opacity: isCollapsed ? 0 : 1, scale: isCollapsed ? 0.8 : 1 }}
                  transition={{ duration: 0.2 }}
                >
                  {item.badge}
                </motion.span>
              )}
            </motion.button>
          );
        })}
      </nav>

      {/* Footer */}
      {!isCollapsed && (
        <motion.div
          className="px-6 py-4 border-t border-[rgba(139,115,85,0.15)]"
          initial={false}
          animate={{ opacity: isCollapsed ? 0 : 1 }}
          transition={{ duration: 0.2 }}
        >
          <motion.button
            onClick={onToggleVersion}
            className="text-[#8b7963] text-xs flex items-center gap-2 hover:text-[#a67c52] transition-colors cursor-pointer w-full"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.8 }}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            title={isV2 ? "点击切换到 VLM 模式" : "点击切换到 OCR 模式"}
          >
            <div className="w-2 h-2 rounded-full bg-[#6b9080] animate-pulse flex-shrink-0" />
            <span className="min-w-0">
              <span className="font-semibold">
                {isV2 ? 'OCR模式 v2.0.0' : 'VLM模式 v1.0.0'}
              </span>
              <span className="text-[10px] text-[#a8937d] ml-1">
                {isV2 ? '(点击切换 VLM v1.0.0)' : '(点击切换 OCR v2.0.0)'}
              </span>
            </span>
          </motion.button>
        </motion.div>
      )}
    </motion.div>
  );
}

import { Bell, User, Activity, Upload } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useUploadTasks } from '../src/context/UploadTaskContext';

interface HeaderProps {
  title: string;
  sidebarCollapsed?: boolean;
}

export function Header({ title, sidebarCollapsed = false }: HeaderProps) {
  const { tasks } = useUploadTasks();
  const activeTasks = tasks.filter(t => 
    t.status === 'uploading' || t.status === 'extracting' || t.status === 'chunking'
  );
  return (
    <motion.header
      className="h-16 glass fixed top-0 right-0 z-40 border-b border-[rgba(139,115,85,0.15)]"
      initial={false}
      animate={{ left: sidebarCollapsed ? '80px' : '260px' }}
      transition={{ duration: 0.3, ease: 'easeInOut' }}
    >
      <div className="h-full px-6 flex items-center justify-between">
        <motion.h2
          className="text-[#3d3028] text-xl font-serif font-semibold"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
        >
          {title}
        </motion.h2>

        <div className="flex items-center gap-3">
          {/* Upload Tasks Indicator */}
          <AnimatePresence>
            {activeTasks.length > 0 && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                className="flex items-center gap-2 px-3 py-1.5 rounded-lg glass border border-[rgba(166,124,82,0.25)] bg-[rgba(166,124,82,0.08)]"
                whileHover={{ scale: 1.03 }}
                title={`${activeTasks.length} 个上传任务进行中`}
              >
                <Upload size={14} className="text-[#a67c52] animate-pulse" />
                <span className="text-xs text-[#a67c52] font-medium">
                  {activeTasks.length} 个任务
                </span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Activity Indicator */}
          <motion.div
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg glass border border-[rgba(139,115,85,0.15)]"
            whileHover={{ scale: 1.03 }}
          >
            <Activity size={14} className="text-[#6b9080]" />
            <span className="text-xs text-[#8b7963] font-medium">运行中</span>
          </motion.div>

          <motion.button
            className="w-10 h-10 rounded-lg glass-strong flex items-center justify-center transition-all duration-300 hover:bg-[rgba(166,124,82,0.1)] hover:shadow-md relative group"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <Bell size={18} className="text-[#8b7963] group-hover:text-[#a67c52] transition-colors" />
            <div className="absolute top-2 right-2 w-2 h-2 bg-[#b85c4c] rounded-full animate-pulse" />
          </motion.button>

          <motion.button
            className="w-10 h-10 rounded-lg bg-gradient-to-br from-[#a67c52] to-[#8b7355] flex items-center justify-center shadow-md hover:shadow-lg transition-all duration-300"
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
          >
            <User size={18} className="text-white" />
          </motion.button>
        </div>
      </div>
    </motion.header>
  );
}

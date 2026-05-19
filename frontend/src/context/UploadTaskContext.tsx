import { createContext, useContext, useState, useCallback, ReactNode } from 'react';

export interface UploadTask {
  id: string;
  fileName: string;
  kbId: string;
  kbName: string;
  status: 'uploading' | 'extracting' | 'chunking' | 'completed' | 'error';
  progress: number; // 0-100
  currentStep: string;
  estimatedTime?: number; // 预计剩余时间（秒）
  error?: string;
  startTime: number;
}

interface UploadTaskContextType {
  tasks: UploadTask[];
  addTask: (task: Omit<UploadTask, 'id' | 'startTime'>) => string;
  updateTask: (id: string, updates: Partial<UploadTask>) => void;
  removeTask: (id: string) => void;
  clearCompleted: () => void;
}

const UploadTaskContext = createContext<UploadTaskContextType | undefined>(undefined);

export function UploadTaskProvider({ children }: { children: ReactNode }) {
  const [tasks, setTasks] = useState<UploadTask[]>([]);

  const addTask = useCallback((task: Omit<UploadTask, 'id' | 'startTime'>) => {
    const id = `task_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const newTask: UploadTask = {
      ...task,
      id,
      startTime: Date.now(),
    };
    setTasks((prev) => [...prev, newTask]);
    return id;
  }, []);

  const updateTask = useCallback((id: string, updates: Partial<UploadTask>) => {
    setTasks((prev) =>
      prev.map((task) => (task.id === id ? { ...task, ...updates } : task))
    );
  }, []);

  const removeTask = useCallback((id: string) => {
    setTasks((prev) => prev.filter((task) => task.id !== id));
  }, []);

  const clearCompleted = useCallback(() => {
    setTasks((prev) => prev.filter((task) => task.status !== 'completed' && task.status !== 'error'));
  }, []);

  return (
    <UploadTaskContext.Provider value={{ tasks, addTask, updateTask, removeTask, clearCompleted }}>
      {children}
    </UploadTaskContext.Provider>
  );
}

export function useUploadTasks() {
  const context = useContext(UploadTaskContext);
  if (!context) {
    throw new Error('useUploadTasks must be used within UploadTaskProvider');
  }
  return context;
}


# 论文辅助写作模块实现文档

本文档详细描述 JY-RAG-3500 系统中"论文辅助写作"模块的技术实现。

## 1. 模块概述

论文辅助写作模块是一个基于 RAG 的学术写作辅助工具，支持：
- 预设论文章节提示词模板
- 基于知识库的智能内容生成
- 流式输出与实时预览
- 引用来源追溯
- 可配置的 LLM 参数

## 2. 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                     前端 (React)                             │
├─────────────────────────────────────────────────────────────┤
│  PaperWriting.tsx                                            │
│  ├─ 用户输入课题                                              │
│  ├─ 选择知识库                                                │
│  ├─ 选择论文章节                                              │
│  └─ 调用 /chat API 生成内容                                   │
└────────────────────┬────────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────────┐
│             对话服务 (FastAPI - Port 3513)                   │
├─────────────────────────────────────────────────────────────┤
│  kb_chat.py                                                  │
│  ├─ 接收带系统提示词的请求                                     │
│  ├─ 从 Milvus 检索相关文献                                    │
│  ├─ 构建学术写作上下文                                         │
│  ├─ 调用 LLM 生成论文内容                                     │
│  └─ 流式返回生成结果                                          │
└────────────────────┬────────────────────────────────────────┘
                     │
            ┌────────┴────────┐
            ▼                 ▼
    ┌───────────────┐   ┌──────────────┐
    │ Milvus API    │   │ LLM API      │
    │ (Port 3512)   │   │ (DashScope)  │
    └───────────────┘   └──────────────┘
```

## 3. 前端实现

### 3.1 核心组件

**文件**: `frontend/components/PaperWriting.tsx`

### 3.2 系统提示词 (第48-56行)

```typescript
const SYSTEM_PROMPT = `你是一位在等离子体物理与薄膜沉积领域拥有二十年研究经验的资深教授，
同时也是国家自然科学基金的资深评审专家。你的任务是帮助研究生撰写高质量的学术论文。

写作要求：
1. 使用严谨的学术语言，避免口语化表达
2. 论述要有逻辑性，层次分明
3. 适当引用文献支持论点
4. 保持客观中立的学术态度
5. 注意专业术语的准确使用`;
```

### 3.3 提示词模板系统 (第59-187行)

```typescript
interface PromptSection {
  id: string;
  title: string;
  prompt: string;
}

const promptSections: PromptSection[] = [
  {
    id: 'background',
    title: '1.1 研究背景与意义',
    prompt: `请为研究课题"{topic}"撰写"研究背景与意义"部分。

写作要求：
1. 产业发展趋势：阐述该技术在相关产业中的应用前景和市场需求
2. 技术特点与优势：分析该技术相比传统方法的优势
3. 数值模拟的必要性：说明为什么需要进行数值模拟研究

开篇句式参考：
- "随着...的快速发展，..."
- "近年来，...技术在...领域得到了广泛应用"
- "...作为一种新兴技术，具有...等优点"

字数要求：800-1200字`
  },
  {
    id: 'overview',
    title: '1.2 核心技术原理概述',
    prompt: `请为研究课题"{topic}"撰写"核心技术原理概述"部分。

写作要求：
1. 技术发展历程：简要回顾该技术的发展历史
2. 基本原理介绍：详细阐述技术的工作原理和机制
3. 关键参数分析：分析影响技术性能的关键参数

字数要求：600-1000字`
  },
  {
    id: 'status',
    title: '1.3 国内外研究现状',
    prompt: `请为研究课题"{topic}"撰写"国内外研究现状"部分。

写作要求：
1. 国际研究进展：综述国外主要研究团队的研究成果
2. 国内研究进展：综述国内主要研究团队的研究成果
3. 现有问题与不足：指出当前研究中存在的问题和研究空白
4. 发展趋势：分析该领域的未来发展方向

注意事项：
- 按时间顺序或研究主题组织内容
- 对重要文献进行适当评述
- 体现对领域发展脉络的把握

字数要求：1500-2500字`
  },
  {
    id: 'innovation',
    title: '1.4 研究内容及章节安排',
    prompt: `请为研究课题"{topic}"撰写"研究内容及章节安排"部分。

写作要求：
1. 研究目标：明确本研究要解决的核心问题
2. 主要创新点：列出本研究的创新之处（2-3点）
3. 章节安排：说明各章节的主要内容

章节安排格式示例：
- 第一章：绪论，介绍研究背景、意义和研究现状
- 第二章：理论基础，阐述相关理论和模型
- 第三章：数值模型建立...
- ...

字数要求：800-1000字`
  }
];
```

### 3.4 状态管理 (第190-216行)

```typescript
// 按小节存储内容和来源
const [generatedContentBySection, setGeneratedContentBySection] =
  useState<Record<string, string>>({});
const [sourcesBySection, setSourcesBySection] =
  useState<Record<string, SourceDocument[]>>({});

// 当前选中状态
const [selectedSection, setSelectedSection] = useState<PromptSection>(promptSections[0]);
const [selectedKB, setSelectedKB] = useState<KnowledgeBase | null>(null);

// 用户输入
const [topic, setTopic] = useState('');

// 加载状态
const [isLoading, setIsLoading] = useState(false);

// LLM 配置
const [llmConfig, setLLMConfig] = useState<LLMConfig>({
  api_url: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  api_key: '',
  model_name: 'qwen3-max',
  temperature: 0.7,
  max_tokens: 4000
});

// 取消请求控制器
const abortControllerRef = useRef<AbortController | null>(null);
```

### 3.5 知识库初始化 (第217-264行)

```typescript
useEffect(() => {
  const fetchData = async () => {
    try {
      // 1. 获取知识库列表
      const kbResponse = await fetch(`${config.milvusApiUrl}/knowledge_base/list`);
      const kbResult = await kbResponse.json();

      // 2. 根据版本过滤知识库
      const filteredKBs = kbResult.knowledge_bases.filter((kb: any) => {
        const displayName = kb.display_name || kb.collection_name || '';
        const isV2KB = displayName.endsWith('_v2');
        return isV2 ? isV2KB : !isV2KB;
      });

      // 3. V2 模式去除 _v2 后缀显示
      const processedKBs = filteredKBs.map((kb: any) => {
        if (isV2 && kb.display_name?.endsWith('_v2')) {
          return {
            ...kb,
            display_name: kb.display_name.slice(0, -3)
          };
        }
        return kb;
      });

      setKnowledgeBases(processedKBs);

      // 4. 获取默认 LLM 配置
      const configResponse = await fetch(`${config.chatApiUrl}/config/default`);
      const configResult = await configResponse.json();

      if (configResult.status === 'success') {
        setLLMConfig(prev => ({
          ...prev,
          ...configResult.config.llm,
          max_tokens: 4000  // 论文写作需要更长的输出
        }));
        setAvailableModels(configResult.config.available_models);
      }
    } catch (error) {
      console.error('初始化失败:', error);
      toast.error('加载配置失败');
    }
  };

  fetchData();
}, [isV2]);
```

### 3.6 内容生成流程 (第276-383行)

```typescript
const handleGenerate = async () => {
  // 1. 参数校验
  if (!topic.trim()) {
    toast.error('请输入研究课题');
    return;
  }
  if (!selectedKB) {
    toast.error('请选择知识库');
    return;
  }

  // 2. 初始化状态
  setIsLoading(true);
  abortControllerRef.current = new AbortController();

  // 3. 清空当前小节内容
  setGeneratedContentBySection(prev => ({
    ...prev,
    [selectedSection.id]: ''
  }));
  setSourcesBySection(prev => ({
    ...prev,
    [selectedSection.id]: []
  }));

  try {
    // 4. 构建完整提示词（替换课题占位符）
    const finalPrompt = selectedSection.prompt.replace('{topic}', topic);

    // 5. 构建请求体
    const requestBody = {
      query: finalPrompt,
      collection_name: selectedKB.collection_id,
      llm_config: llmConfig,
      system_prompt: SYSTEM_PROMPT,
      top_k: 10,
      score_threshold: 0.3,
      use_reranker: false,
      stream: true,
      return_source: true,
      history: [],
      milvus_api_url: config.milvusApiUrl
    };

    // 6. 发送请求
    const response = await fetch(`${config.chatApiUrl}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
      signal: abortControllerRef.current.signal
    });

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // 7. 流式处理响应
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let accumulatedContent = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value);
      const lines = chunk.split('\n').filter(line => line.trim());

      for (const line of lines) {
        try {
          const data = JSON.parse(line);

          switch (data.type) {
            case 'content':
              // 累积内容并实时更新
              accumulatedContent += data.data;
              setGeneratedContentBySection(prev => ({
                ...prev,
                [selectedSection.id]: accumulatedContent
              }));
              break;

            case 'sources':
              // 保存来源文档
              setSourcesBySection(prev => ({
                ...prev,
                [selectedSection.id]: data.data
              }));
              break;

            case 'metadata':
              // 记录性能指标
              console.log('生成元数据:', data.data);
              break;

            case 'error':
              toast.error(data.data.message || '生成失败');
              break;
          }
        } catch (parseError) {
          console.error('解析响应失败:', parseError);
        }
      }
    }

    toast.success(`${selectedSection.title} 生成完成`);

  } catch (error: any) {
    if (error.name === 'AbortError') {
      toast.info('已取消生成');
    } else {
      console.error('生成失败:', error);
      toast.error('生成失败，请重试');
    }
  } finally {
    setIsLoading(false);
    abortControllerRef.current = null;
  }
};
```

### 3.7 取消生成 (第372-378行)

```typescript
const handleCancel = () => {
  if (abortControllerRef.current) {
    abortControllerRef.current.abort();
    setIsLoading(false);
  }
};
```

## 4. UI 布局结构

### 4.1 整体布局

```
┌─────────────────────────────────────────────────────────────────────┐
│                           顶部工具栏                                 │
│  ┌──────────────┐  ┌──────────────────────┐  ┌─────────┐           │
│  │ 知识库选择器  │  │   当前小节: 1.1 ...  │  │ 设置按钮 │           │
│  └──────────────┘  └──────────────────────┘  └─────────┘           │
├──────────────────┬──────────────────────────────────────────────────┤
│   左侧提示词面板  │                  主内容区域                       │
│                  │                                                  │
│  ┌────────────┐  │  ┌─────────────────────────────────────────────┐│
│  │ 1.1 研究背景│  │  │ 课题输入框                                   ││
│  │   与意义    │  │  │ ┌─────────────────────────────┐  ┌───────┐ ││
│  ├────────────┤  │  │ │ 请输入研究课题...            │  │ 生成  │ ││
│  │ 1.2 核心技术│  │  │ └─────────────────────────────┘  └───────┘ ││
│  │   原理概述  │  │  └─────────────────────────────────────────────┘│
│  ├────────────┤  │                                                  │
│  │ 1.3 国内外  │  │  ┌─────────────────────────────────────────────┐│
│  │   研究现状  │  │  │                                             ││
│  ├────────────┤  │  │           生成内容展示区域                    ││
│  │ 1.4 研究内容│  │  │         (Markdown 渲染)                      ││
│  │   及章节安排│  │  │                                             ││
│  └────────────┘  │  │                                             ││
│                  │  └─────────────────────────────────────────────┘│
│  ┌────────────┐  │                                                  │
│  │ 当前提示词  │  │  ┌─────────────────────────────────────────────┐│
│  │ 预览区域   │  │  │ 引用来源 (可展开)                            ││
│  │            │  │  │ ├─ 来源1: xxx.pdf (相关度: 0.85)            ││
│  │            │  │  │ ├─ 来源2: yyy.pdf (相关度: 0.82)            ││
│  └────────────┘  │  └─────────────────────────────────────────────┘│
└──────────────────┴──────────────────────────────────────────────────┘
```

### 4.2 左侧提示词面板 (第387-430行)

```tsx
<div className="w-72 border-r border-[#a67c52]/20 flex flex-col">
  {/* 标题 */}
  <div className="p-4 border-b border-[#a67c52]/20">
    <h2 className="text-[#2d2418] font-semibold">绪论提示词</h2>
  </div>

  {/* 小节列表 */}
  <ScrollArea className="flex-1">
    <div className="p-2 space-y-1">
      {promptSections.map((section) => (
        <button
          key={section.id}
          onClick={() => setSelectedSection(section)}
          className={cn(
            "w-full text-left p-3 rounded-lg transition-colors",
            selectedSection.id === section.id
              ? "bg-[rgba(166,124,82,0.15)] border-l-2 border-[#a67c52]"
              : "hover:bg-[rgba(166,124,82,0.08)]"
          )}
        >
          <div className="flex items-center gap-2">
            {selectedSection.id === section.id && (
              <div className="w-2 h-2 rounded-full bg-[#a67c52]" />
            )}
            <span className="text-[#2d2418] text-sm">{section.title}</span>
          </div>
        </button>
      ))}
    </div>
  </ScrollArea>

  {/* 当前提示词预览 */}
  <div className="p-4 border-t border-[#a67c52]/20">
    <p className="text-xs text-[#5c4a3a] mb-2">当前提示词:</p>
    <ScrollArea className="h-32">
      <p className="text-xs text-[#2d2418] whitespace-pre-wrap">
        {selectedSection.prompt.replace('{topic}', topic || '[课题名称]')}
      </p>
    </ScrollArea>
  </div>
</div>
```

### 4.3 生成内容展示 (第506-529行)

```tsx
<div className="flex-1 overflow-auto p-6">
  {generatedContentBySection[selectedSection.id] ? (
    <div className="bg-white rounded-lg p-6 shadow-sm">
      <ReactMarkdown
        className="prose prose-stone max-w-none"
        components={{
          h1: ({ children }) => (
            <h1 className="text-[#a67c52] font-serif text-2xl mb-4">{children}</h1>
          ),
          h2: ({ children }) => (
            <h2 className="text-[#a67c52] font-serif text-xl mb-3">{children}</h2>
          ),
          h3: ({ children }) => (
            <h3 className="text-[#a67c52] font-serif text-lg mb-2">{children}</h3>
          ),
          p: ({ children }) => (
            <p className="text-[#2d2418] mb-4 leading-relaxed">{children}</p>
          ),
          strong: ({ children }) => (
            <strong className="text-[#8b7355] font-semibold">{children}</strong>
          ),
          code: ({ children }) => (
            <code className="bg-[rgba(235,231,221,0.5)] px-1 rounded">{children}</code>
          )
        }}
      >
        {generatedContentBySection[selectedSection.id]}
      </ReactMarkdown>
    </div>
  ) : (
    <div className="h-full flex items-center justify-center">
      <div className="text-center">
        <div className="w-16 h-16 mx-auto mb-4 rounded-lg bg-[#a67c52]/10
                        flex items-center justify-center">
          <FileText className="w-8 h-8 text-[#a67c52]" />
        </div>
        <p className="text-[#5c4a3a]">输入课题后点击生成按钮</p>
      </div>
    </div>
  )}
</div>
```

### 4.4 引用来源展示 (第535-562行)

```tsx
{sourcesBySection[selectedSection.id]?.length > 0 && (
  <Collapsible className="mt-6">
    <CollapsibleTrigger className="flex items-center gap-2 text-[#5c4a3a]
                                    hover:text-[#2d2418] transition-colors">
      <ChevronRight className="w-4 h-4" />
      <span className="text-sm">
        引用来源 ({sourcesBySection[selectedSection.id].length})
      </span>
    </CollapsibleTrigger>
    <CollapsibleContent className="mt-4 space-y-2">
      {sourcesBySection[selectedSection.id].map((source, index) => (
        <div
          key={index}
          className="p-3 bg-white rounded border border-[#a67c52]/20"
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-[#2d2418]">
              {source.filename}
            </span>
            <span className="text-xs text-[#5c4a3a]">
              相关度: {(source.score * 100).toFixed(1)}%
            </span>
          </div>
          <p className="text-xs text-[#5c4a3a] line-clamp-3">
            {source.chunk_text}
          </p>
        </div>
      ))}
    </CollapsibleContent>
  </Collapsible>
)}
```

### 4.5 配置面板 (第583-664行)

```tsx
{showSettings && (
  <div className="w-80 border-l border-[#a67c52]/20 p-4 space-y-4">
    <h3 className="text-[#2d2418] font-semibold">生成设置</h3>

    {/* 模型选择 */}
    <div className="space-y-2">
      <Label className="text-[#5c4a3a]">模型</Label>
      <Select
        value={llmConfig.model_name}
        onValueChange={(value) => setLLMConfig(prev => ({
          ...prev,
          model_name: value
        }))}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {availableModels.map((model) => (
            <SelectItem key={model.name} value={model.name}>
              {model.display}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>

    {/* Temperature 滑块 */}
    <div className="space-y-2">
      <Label className="text-[#5c4a3a]">
        Temperature: {llmConfig.temperature}
      </Label>
      <Slider
        value={[llmConfig.temperature]}
        onValueChange={([value]) => setLLMConfig(prev => ({
          ...prev,
          temperature: value
        }))}
        min={0}
        max={2}
        step={0.1}
      />
    </div>

    {/* 最大 Token 数 */}
    <div className="space-y-2">
      <Label className="text-[#5c4a3a]">最大生成长度</Label>
      <Input
        type="number"
        value={llmConfig.max_tokens}
        onChange={(e) => setLLMConfig(prev => ({
          ...prev,
          max_tokens: parseInt(e.target.value) || 4000
        }))}
        className="border-[#a67c52]/30"
      />
    </div>

    {/* API Key */}
    <div className="space-y-2">
      <Label className="text-[#5c4a3a]">API Key</Label>
      <Input
        type="password"
        value={llmConfig.api_key}
        onChange={(e) => setLLMConfig(prev => ({
          ...prev,
          api_key: e.target.value
        }))}
        placeholder="sk-..."
        className="border-[#a67c52]/30"
      />
    </div>
  </div>
)}
```

## 5. 后端 API 集成

论文辅助写作模块复用对话服务的 `/chat` 端点，通过以下参数定制行为：

### 5.1 请求结构

```typescript
interface PaperWritingRequest {
  query: string;              // 完整提示词（小节模板 + 课题）
  collection_name: string;    // 知识库 ID
  llm_config: {
    api_url: string;
    api_key: string;
    model_name: string;       // 推荐 qwen3-max
    temperature: number;      // 推荐 0.7
    max_tokens: number;       // 推荐 4000（长文本输出）
  };
  system_prompt: string;      // 学术写作系统提示词
  top_k: number;              // 召回文档数，默认 10
  score_threshold: number;    // 相似度阈值，默认 0.3
  use_reranker: boolean;      // 是否使用重排序
  stream: boolean;            // 流式输出
  return_source: boolean;     // 返回引用来源
  history: [];                // 论文写作不需要历史
}
```

### 5.2 响应格式 (NDJSON)

```json
{"type": "content", "data": "随着..."}
{"type": "content", "data": "技术的"}
{"type": "content", "data": "发展..."}
{"type": "sources", "data": [{"chunk_text": "...", "filename": "ref.pdf", "score": 0.85}]}
{"type": "metadata", "data": {"retrieve_time": 0.5, "llm_time": 8.2, "total_time": 8.7, "documents_count": 10}}
```

## 6. 数据流程图

```
┌─────────────────┐
│ 用户输入课题     │
└────────┬────────┘
         ▼
┌─────────────────┐
│ 选择知识库       │ ← GET /knowledge_base/list
└────────┬────────┘
         ▼
┌─────────────────┐
│ 选择论文小节     │ ← 4 个预设提示词模板
└────────┬────────┘
         ▼
┌─────────────────┐
│ 点击"生成"按钮  │
└────────┬────────┘
         ▼
┌─────────────────────────────────────────────┐
│ 构建完整提示词                               │
│ ├─ 系统提示词 (学术写作身份设定)             │
│ ├─ 用户提示词 (小节模板 + 课题替换)          │
│ └─ 上下文 (检索到的相关文献)                 │
└────────┬────────────────────────────────────┘
         ▼
┌─────────────────────────────────────────────┐
│ POST /chat                                   │
│ ├─ 1. Milvus 检索 (top_k=10, threshold=0.3) │
│ ├─ 2. 格式化上下文                           │
│ ├─ 3. LLM 流式生成                          │
│ └─ 4. 返回内容 + 来源 + 元数据               │
└────────┬────────────────────────────────────┘
         ▼
┌─────────────────────────────────────────────┐
│ 前端实时显示                                 │
│ ├─ Markdown 渲染生成内容                    │
│ ├─ 展示引用来源列表                         │
│ └─ 按小节 ID 独立存储                       │
└─────────────────────────────────────────────┘
```

## 7. 配置项

### 7.1 前端配置

```typescript
// frontend/src/config.ts
export const config = {
  milvusApiUrl: 'http://localhost:3512',
  chatApiUrl: 'http://localhost:3513'
};
```

### 7.2 推荐 LLM 参数

| 参数 | 推荐值 | 说明 |
|------|-------|------|
| model_name | qwen3-max | 更强的长文本生成能力 |
| temperature | 0.7 | 平衡创造性和准确性 |
| max_tokens | 4000 | 满足各小节字数要求 |
| top_k | 10 | 召回足够的参考文献 |
| score_threshold | 0.3 | 过滤低相关性文档 |

## 8. 关键特性

| 特性 | 实现位置 | 说明 |
|------|---------|------|
| 预设提示词模板 | PaperWriting.tsx L59-187 | 4 个论文小节模板 |
| 课题动态替换 | PaperWriting.tsx L302 | `{topic}` 占位符替换 |
| 流式输出 | PaperWriting.tsx L330-365 | NDJSON 实时解析 |
| 按小节存储 | PaperWriting.tsx L193-203 | 独立管理每个小节内容 |
| 取消生成 | PaperWriting.tsx L372-378 | AbortController 支持 |
| 引用来源 | PaperWriting.tsx L535-562 | 可展开查看来源文档 |
| Markdown 渲染 | PaperWriting.tsx L506-529 | 自定义学术风格样式 |
| 实时配置 | PaperWriting.tsx L583-664 | 无需重启即刻生效 |

## 9. 关键文件索引

| 文件 | 路径 | 功能 |
|------|------|------|
| PaperWriting.tsx | `frontend/components/PaperWriting.tsx` | 前端主组件 |
| kb_chat.py | `backend/chat/kb_chat.py` | 后端对话服务 |
| milvus_api.py | `backend/Database/milvus_server/milvus_api.py` | 向量检索服务 |
| config.ts | `frontend/src/config.ts` | API 配置 |
| Guidelines.md | `docs/Guidelines.md` | 设计规范 |

## 10. 与对话模块的区别

| 特性 | 对话模块 | 论文辅助写作模块 |
|------|---------|----------------|
| 系统提示词 | 通用 AI 助手 | 学术写作专家身份 |
| 用户提示词 | 自由输入 | 预设模板 + 课题 |
| max_tokens | 2000 | 4000 |
| 历史对话 | 支持多轮 | 不需要历史 |
| 内容存储 | 按会话存储 | 按小节独立存储 |
| UI 结构 | 对话列表 | 小节选择器 + 预览 |

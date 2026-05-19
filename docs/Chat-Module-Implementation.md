# 对话模块实现文档

本文档详细描述 JY-RAG-3500 系统中"对话"模块的技术实现。

## 1. 模块概述

对话模块是一个基于 RAG（检索增强生成）的智能问答系统，支持：
- 基于知识库的语义检索
- 流式响应输出
- 多轮对话历史
- 可配置的 LLM 参数
- 会话持久化存储

## 2. 系统架构

```
┌─────────────────────────────────────────────────────────────┐
│                     前端 (React)                             │
├─────────────────────────────────────────────────────────────┤
│  Chat.tsx                                                    │
│  ├─ 用户输入 → Message 对象                                   │
│  ├─ 获取知识库列表 (Milvus API)                               │
│  └─ POST /chat 流式请求                                      │
└────────────────────┬────────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────────┐
│             对话服务 (FastAPI - Port 3513)                   │
├─────────────────────────────────────────────────────────────┤
│  kb_chat.py                                                  │
│  ├─ 解析 ChatRequest                                         │
│  ├─ 调用 Milvus Search API (向量检索)                         │
│  ├─ [可选] 重排序文档                                         │
│  ├─ 格式化上下文                                              │
│  ├─ 构建提示词模板                                            │
│  ├─ 调用 LLM API (AsyncOpenAI)                               │
│  └─ 流式返回 NDJSON 响应                                      │
└────────────────────┬────────────────────────────────────────┘
                     │
            ┌────────┴────────┐
            ▼                 ▼
    ┌───────────────┐   ┌──────────────┐
    │ Milvus API    │   │ LLM API      │
    │ (Port 3512)   │   │ (DashScope)  │
    ├───────────────┤   ├──────────────┤
    │ 向量检索       │   │ 生成回复      │
    │ 知识库管理     │   │              │
    └───────────────┘   └──────────────┘
```

## 3. 前端实现

### 3.1 核心组件

**文件**: `frontend/components/Chat.tsx` (704行)

### 3.2 数据结构

```typescript
// 消息结构
interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  sources?: SourceDocument[];
  isStreaming?: boolean;
}

// 来源文档
interface SourceDocument {
  chunk_text: string;
  filename: string;
  score: number;
  retrieval_score?: number;
  rerank_score?: number;
}

// 知识库
interface KnowledgeBase {
  collection_id: string;
  display_name: string;
}

// 会话
interface ChatSession {
  id: string;
  title: string;
  messages: Message[];
  knowledgeBaseId: string;
  knowledgeBaseName: string;
  createdAt: string;
  updatedAt: string;
}
```

### 3.3 状态管理

```typescript
// 核心状态 (第60-79行)
const [message, setMessage] = useState('');              // 当前输入
const [messages, setMessages] = useState<Message[]>([]); // 消息列表
const [isLoading, setIsLoading] = useState(false);       // 加载状态
const [selectedKB, setSelectedKB] = useState<KnowledgeBase | null>(null);
const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
const [llmConfig, setLLMConfig] = useState<LLMConfig>(defaultLLMConfig);
const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
```

### 3.4 知识库加载 (第82-141行)

```typescript
useEffect(() => {
  const fetchData = async () => {
    // 1. 获取知识库列表
    const kbResponse = await fetch(`${config.milvusApiUrl}/knowledge_base/list`);
    const kbResult = await kbResponse.json();

    // 2. 根据版本过滤 (V1/V2)
    const filteredKBs = kbResult.knowledge_bases.filter((kb) => {
      const isV2KB = kb.display_name?.endsWith('_v2');
      return isV2 ? isV2KB : !isV2KB;
    });

    // 3. 加载默认 LLM 配置
    const configResponse = await fetch(`${config.chatApiUrl}/config/default`);
    const configResult = await configResponse.json();
    setLLMConfig(configResult.config.llm);

    // 4. 从 localStorage 恢复会话
    const savedSessions = localStorage.getItem('chat_sessions');
    if (savedSessions) {
      setChatSessions(JSON.parse(savedSessions));
    }
  };
  fetchData();
}, [isV2]);
```

### 3.5 消息发送流程 (第198-321行)

```typescript
const handleSendMessage = async () => {
  // 1. 参数校验
  if (!message.trim() || isLoading || !selectedKB) return;

  // 2. 创建用户消息
  const userMessage: Message = {
    id: Date.now().toString(),
    role: 'user',
    content: message,
    timestamp: new Date().toISOString()
  };

  // 3. 创建助手消息占位符
  const assistantMessage: Message = {
    id: (Date.now() + 1).toString(),
    role: 'assistant',
    content: '',
    timestamp: new Date().toISOString(),
    isStreaming: true
  };

  // 4. 更新消息列表
  setMessages(prev => [...prev, userMessage, assistantMessage]);
  setMessage('');
  setIsLoading(true);

  // 5. 发送请求
  const requestBody = {
    query: message,
    collection_name: selectedKB.collection_id,
    llm_config: llmConfig,
    top_k: 10,
    score_threshold: 0.3,
    stream: true,
    return_source: true,
    history: messages.slice(-10).map(m => ({ role: m.role, content: m.content }))
  };

  const response = await fetch(`${config.chatApiUrl}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requestBody),
    signal: abortController.signal
  });

  // 6. 流式处理响应
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let accumulatedContent = '';
  let sources: SourceDocument[] = [];

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    const chunk = decoder.decode(value);
    const lines = chunk.split('\n').filter(line => line.trim());

    for (const line of lines) {
      const data = JSON.parse(line);

      switch (data.type) {
        case 'content':
          accumulatedContent += data.data;
          // 实时更新消息内容
          setMessages(prev => prev.map(m =>
            m.id === assistantMessage.id
              ? { ...m, content: accumulatedContent }
              : m
          ));
          break;
        case 'sources':
          sources = data.data;
          break;
        case 'metadata':
          console.log('性能指标:', data.data);
          break;
        case 'error':
          toast.error(data.data.message);
          break;
      }
    }
  }

  // 7. 完成流式输出
  setMessages(prev => prev.map(m =>
    m.id === assistantMessage.id
      ? { ...m, isStreaming: false, sources }
      : m
  ));

  // 8. 保存会话到 localStorage
  saveSession();
  setIsLoading(false);
};
```

### 3.6 会话管理 (第152-195行)

```typescript
// 保存会话
const saveSession = () => {
  const session: ChatSession = {
    id: currentSessionId || Date.now().toString(),
    title: messages[0]?.content.slice(0, 30) || '新对话',
    messages,
    knowledgeBaseId: selectedKB?.collection_id || '',
    knowledgeBaseName: selectedKB?.display_name || '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  setChatSessions(prev => {
    const updated = prev.filter(s => s.id !== session.id);
    const newSessions = [session, ...updated].slice(0, 50); // 最多保存50个会话
    localStorage.setItem('chat_sessions', JSON.stringify(newSessions));
    return newSessions;
  });
};
```

## 4. 后端实现

### 4.1 核心服务

**文件**: `backend/chat/kb_chat.py` (950+行)

### 4.2 数据模型 (第26-79行)

```python
class Message(BaseModel):
    role: str  # 'user' | 'assistant'
    content: str

class LLMConfig(BaseModel):
    api_url: str = "https://dashscope.aliyuncs.com/compatible-mode/v1"
    api_key: str = ""
    model_name: str = "qwen-plus"
    temperature: float = 0.7
    max_tokens: int = 2000

class RerankerConfig(BaseModel):
    api_url: str
    api_key: str
    model_name: str
    top_n: int = 5

class SourceDocument(BaseModel):
    chunk_text: str
    filename: str
    score: float
    retrieval_score: Optional[float] = None
    rerank_score: Optional[float] = None

class ChatRequest(BaseModel):
    query: str
    collection_name: str
    llm_config: LLMConfig
    top_k: int = 10
    score_threshold: float = 0.5
    use_reranker: bool = False
    reranker_config: Optional[RerankerConfig] = None
    history: List[Message] = []
    stream: bool = True
    system_prompt: Optional[str] = None
    return_source: bool = True
    milvus_api_url: str = "http://localhost:3512"
```

### 4.3 ChatService 类

#### 4.3.1 文档检索 (第103-160行)

```python
async def retrieve_documents(
    self,
    query: str,
    collection_name: str,
    milvus_api_url: str,
    top_k: int = 10,
    score_threshold: float = 0.3
) -> List[Dict]:
    """从 Milvus 检索相关文档"""
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{milvus_api_url}/search",
            json={
                "collection_name": collection_name,
                "query_text": query,
                "top_k": top_k
            }
        )
        result = response.json()

        # 过滤低于阈值的文档
        documents = [
            doc for doc in result.get('results', [])
            if doc.get('score', 0) >= score_threshold
        ]
        return documents
```

#### 4.3.2 重排序支持 (第168-400行)

支持多种重排序模型：

| 模型类型 | 检测方式 | 请求格式 |
|---------|--------|---------|
| Jina AI | `"jina" in model_name` | `{model, query, documents, top_n}` |
| 千问/阿里云 | `"gte-rerank" in model_name` | `{model, input: {query, documents}}` |
| BGE/BAAI | `"bge-reranker" in model_name` | `{query, passages, top_n}` |

```python
async def rerank_documents(
    self,
    query: str,
    documents: List[Dict],
    reranker_config: RerankerConfig
) -> List[Dict]:
    """对检索结果进行重排序"""
    model_name = reranker_config.model_name.lower()

    if "jina" in model_name:
        return await self._rerank_with_jina(query, documents, reranker_config)
    elif "gte-rerank" in model_name:
        return await self._rerank_with_dashscope(query, documents, reranker_config)
    elif "bge-reranker" in model_name:
        return await self._rerank_with_bge(query, documents, reranker_config)
    else:
        return await self._rerank_generic(query, documents, reranker_config)
```

#### 4.3.3 上下文格式化 (第402-434行)

```python
def format_context(self, documents: List[Dict]) -> str:
    """将检索文档格式化为上下文字符串"""
    context_parts = []
    for i, doc in enumerate(documents, 1):
        filename = doc.get('filename', '未知来源')
        score = doc.get('score', 0)
        text = doc.get('chunk_text', '')

        # 提取页码信息
        metadata = doc.get('metadata', {})
        page_start = metadata.get('page_start')
        page_end = metadata.get('page_end')
        page_info = f" (第{page_start}-{page_end}页)" if page_start else ""

        context_parts.append(
            f"[文档片段 {i}] 来源: {filename}{page_info} | 相关度: {score:.3f}\n{text}"
        )

    return "\n\n".join(context_parts)
```

#### 4.3.4 LLM 调用 (第436-496行)

```python
async def call_llm_stream(
    self,
    messages: List[Dict],
    llm_config: LLMConfig
) -> AsyncGenerator[str, None]:
    """流式调用 LLM"""
    client = AsyncOpenAI(
        api_key=llm_config.api_key,
        base_url=llm_config.api_url
    )

    response = await client.chat.completions.create(
        model=llm_config.model_name,
        messages=messages,
        temperature=llm_config.temperature,
        max_tokens=llm_config.max_tokens,
        stream=True
    )

    async for chunk in response:
        if chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content
```

#### 4.3.5 流式响应处理 (第498-668行)

```python
async def chat_stream(self, request: ChatRequest) -> AsyncGenerator[str, None]:
    """完整的 RAG 流式对话流程"""
    start_time = time.time()

    # 1. 检索文档
    retrieve_start = time.time()
    documents = await self.retrieve_documents(
        query=request.query,
        collection_name=request.collection_name,
        milvus_api_url=request.milvus_api_url,
        top_k=request.top_k,
        score_threshold=request.score_threshold
    )
    retrieve_time = time.time() - retrieve_start

    # 2. 可选重排序
    rerank_time = 0
    if request.use_reranker and request.reranker_config:
        rerank_start = time.time()
        documents = await self.rerank_documents(
            query=request.query,
            documents=documents,
            reranker_config=request.reranker_config
        )
        rerank_time = time.time() - rerank_start

    # 3. 格式化上下文
    context = self.format_context(documents)

    # 4. 构建提示词
    prompt = self.default_prompt_template.format(
        context=context,
        query=request.query
    )

    # 5. 构建消息列表
    messages = []
    if request.system_prompt:
        messages.append({"role": "system", "content": request.system_prompt})
    for msg in request.history:
        messages.append({"role": msg.role, "content": msg.content})
    messages.append({"role": "user", "content": prompt})

    # 6. 流式生成
    llm_start = time.time()
    async for token in self.call_llm_stream(messages, request.llm_config):
        yield json.dumps({"type": "content", "data": token}) + "\n"
    llm_time = time.time() - llm_start

    # 7. 返回来源文档
    if request.return_source:
        source_docs = [
            {
                "chunk_text": doc.get("chunk_text", ""),
                "filename": doc.get("filename", ""),
                "score": doc.get("score", 0),
                "retrieval_score": doc.get("retrieval_score"),
                "rerank_score": doc.get("rerank_score")
            }
            for doc in documents
        ]
        yield json.dumps({"type": "sources", "data": source_docs}) + "\n"

    # 8. 返回性能指标
    total_time = time.time() - start_time
    yield json.dumps({
        "type": "metadata",
        "data": {
            "retrieve_time": retrieve_time,
            "rerank_time": rerank_time,
            "llm_time": llm_time,
            "total_time": total_time,
            "documents_count": len(documents)
        }
    }) + "\n"
```

### 4.4 API 端点

```python
@app.get("/")
async def root():
    """健康检查"""
    return {"status": "ok", "service": "KB Chat Service"}

@app.get("/health")
async def health():
    """服务状态"""
    return {"status": "healthy"}

@app.post("/chat")
async def chat(request: ChatRequest):
    """主对话端点"""
    if request.stream:
        return StreamingResponse(
            chat_service.chat_stream(request),
            media_type="application/x-ndjson"
        )
    else:
        return await chat_service.chat_non_stream(request)

@app.get("/config/default")
async def get_default_config():
    """获取默认配置"""
    return {
        "status": "success",
        "config": {
            "llm": {
                "api_url": os.getenv("MODEL_URL"),
                "api_key": "",
                "model_name": os.getenv("MODEL_NAME", "qwen-plus"),
                "temperature": 0.7,
                "max_tokens": 2000
            },
            "available_models": [
                {"name": "qwen-plus", "display": "通义千问 Plus", "provider": "阿里云"},
                {"name": "qwen-max", "display": "通义千问 Max", "provider": "阿里云"},
                {"name": "qwen-turbo", "display": "通义千问 Turbo", "provider": "阿里云"},
                {"name": "qwen3-vl-plus", "display": "通义千问 3 VL Plus", "provider": "阿里云"}
            ]
        }
    }
```

### 4.5 默认提示词模板 (第94-101行)

```python
DEFAULT_PROMPT_TEMPLATE = """你是一个专业的AI助手。请根据以下检索到的相关信息回答用户的问题。

相关信息：
{context}

用户问题：{query}

请基于以上信息给出准确、详细的回答。如果信息不足以回答问题，请如实说明。"""
```

## 5. 向量检索实现

### 5.1 Milvus API 服务

**文件**: `backend/Database/milvus_server/milvus_api.py`

### 5.2 搜索端点 (第661-721行)

```python
@app.post("/search")
async def search_by_text(
    collection_name: str,
    query_text: str,
    top_k: int = 10,
    filter_expr: Optional[str] = None
):
    """基于文本的向量搜索"""
    # 1. 检查 Collection 是否存在
    if not utility.has_collection(collection_name):
        raise HTTPException(status_code=404, detail="Collection not found")

    # 2. 生成查询向量
    query_embedding = generate_embedding(query_text)

    # 3. 加载 Collection
    collection = Collection(collection_name)
    collection.load()

    # 4. 执行向量搜索
    search_params = {
        "metric_type": "COSINE",
        "params": {"nprobe": 10}
    }

    results = collection.search(
        data=[query_embedding],
        anns_field="embedding",
        param=search_params,
        limit=top_k,
        expr=filter_expr,
        output_fields=["chunk_text", "filename", "file_id", "metadata", "created_at"]
    )

    # 5. 格式化结果
    formatted_results = []
    for hits in results:
        for hit in hits:
            formatted_results.append({
                "id": hit.id,
                "score": hit.score,
                "chunk_text": hit.entity.get("chunk_text"),
                "filename": hit.entity.get("filename"),
                "file_id": hit.entity.get("file_id"),
                "metadata": hit.entity.get("metadata"),
                "created_at": hit.entity.get("created_at")
            })

    return {"results": formatted_results}
```

### 5.3 Collection Schema

```python
# 向量维度
EMBEDDING_DIM = 1024

# Collection 字段
fields = [
    FieldSchema(name="id", dtype=DataType.INT64, is_primary=True, auto_id=True),
    FieldSchema(name="chunk_text", dtype=DataType.VARCHAR, max_length=65535),
    FieldSchema(name="filename", dtype=DataType.VARCHAR, max_length=255),
    FieldSchema(name="file_id", dtype=DataType.VARCHAR, max_length=100),
    FieldSchema(name="embedding", dtype=DataType.FLOAT_VECTOR, dim=EMBEDDING_DIM),
    FieldSchema(name="metadata", dtype=DataType.VARCHAR, max_length=65535),
    FieldSchema(name="created_at", dtype=DataType.VARCHAR, max_length=50)
]

# 索引配置
index_params = {
    "metric_type": "COSINE",
    "index_type": "IVF_FLAT",
    "params": {"nlist": 1024}
}
```

## 6. 流式响应格式 (NDJSON)

每行一个 JSON 对象，换行符分隔：

```json
{"type": "content", "data": "生成的"}
{"type": "content", "data": "文本"}
{"type": "content", "data": "内容"}
{"type": "sources", "data": [{"chunk_text": "...", "filename": "...", "score": 0.85}]}
{"type": "metadata", "data": {"retrieve_time": 0.5, "llm_time": 1.2, "total_time": 1.7, "documents_count": 5}}
```

## 7. 配置项

### 7.1 前端环境变量

```bash
VITE_MILVUS_API_URL=http://localhost:3512
VITE_CHAT_API_URL=http://localhost:3513
```

### 7.2 后端环境变量

```bash
# 对话服务
CHAT_SERVICE_PORT=3513
CHAT_SERVICE_HOST=0.0.0.0

# Milvus
MILVUS_HOST=localhost
MILVUS_PORT=19530

# Embedding
EMBEDDING_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
EMBEDDING_MODEL_NAME=text-embedding-v4
EMBEDDING_API_KEY=sk-...

# LLM
MODEL_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
API_KEY=sk-...
MODEL_NAME=qwen-plus
```

## 8. 关键文件索引

| 文件 | 路径 | 功能 |
|------|------|------|
| Chat.tsx | `frontend/components/Chat.tsx` | 前端对话界面组件 |
| kb_chat.py | `backend/chat/kb_chat.py` | RAG 对话服务 |
| milvus_api.py | `backend/Database/milvus_server/milvus_api.py` | 向量数据库 API |
| config.ts | `frontend/src/config.ts` | 前端 API 配置 |
| chat_api_doc.md | `backend/chat/chat_api_doc.md` | API 文档 |

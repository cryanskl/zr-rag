# JY-RAG-3500 多模态 RAG 系统

基于 VLM + OCR 的多模态文档检索增强生成系统。

## 系统架构

```
                    ┌─────────────────┐
                    │    Frontend     │
                    │  (React/Vite)   │
                    │   Port: 3500    │
                    └────────┬────────┘
                             │
         ┌───────────────────┼───────────────────┐
         │                   │                   │
         ▼                   ▼                   ▼
┌─────────────────┐ ┌─────────────────┐ ┌─────────────────┐
│  PDF Extraction │ │  Text Chunker   │ │   Chat Service  │
│   Port: 3510    │ │   Port: 3511    │ │   Port: 3513    │
└─────────────────┘ └─────────────────┘ └─────────────────┘
                             │
                             ▼
                    ┌─────────────────┐
                    │   Milvus API    │
                    │   Port: 3512    │
                    └────────┬────────┘
                             │
              ┌──────────────┴──────────────┐
              │                             │
              ▼                             ▼
     ┌─────────────────┐           ┌─────────────────┐
     │     Milvus      │           │      MySQL      │
     │  Port: 19530    │           │   Port: 3306    │
     └─────────────────┘           └─────────────────┘
```

## 功能特性

- **PDF 文档解析**: 支持多种 OCR 引擎 (MinerU, DeepSeek-OCR, PaddleOCR)
- **智能文本分块**: 基于 Markdown 结构的语义切分
- **向量检索**: 基于 Milvus 的高效向量存储与检索
- **多模态对话**: 支持图文混合的 RAG 对话

## 快速开始

### 方式一: Docker 部署 (推荐)

#### 前置要求

- Docker & Docker Compose
- NVIDIA GPU + NVIDIA Container Toolkit (用于 Milvus GPU 版本)
- 8GB+ 内存

#### 部署步骤

```bash
# 1. 克隆项目
git clone <repository-url>
cd JY-RAG-3500

# 2. 配置环境变量
cp .env.production .env
# 编辑 .env 填入 API 密钥
nano .env

# 3. 构建并启动服务
docker compose build
docker compose up -d

# 4. 查看服务状态
docker compose ps

# 5. 查看日志
docker compose logs -f
```

#### 服务端点

| 服务 | 端口 | 说明 |
|------|------|------|
| Frontend | 3500 | Web 界面 |
| PDF Extraction | 3510 | PDF 解析服务 |
| Text Chunker | 3511 | 文本切分服务 |
| Milvus API | 3512 | 向量数据库 API |
| Chat Service | 3513 | 对话检索服务 |
| Attu | 8080 | Milvus 管理界面 |

### 方式二: 本地开发

#### 前置要求

- Python 3.9+
- Node.js 18+
- Milvus 2.x (本地或 Docker)

#### 启动后端服务

```bash
cd backend

# 创建虚拟环境
python -m venv venv
source venv/bin/activate  # Linux/macOS
# venv\Scripts\activate   # Windows

# 安装依赖
pip install -r requirements.txt

# 配置环境变量
cp .env.example .env
# 编辑 .env 填入配置

# 启动所有服务
./start_all_services.sh
```

#### 启动前端

```bash
cd frontend

# 安装依赖
npm install

# 配置环境变量
cp env.template .env

# 启动开发服务器
npm run dev
```

## 环境变量配置

### 必需配置

```bash
# LLM API (多模态大语言模型)
API_KEY=your_api_key
MODEL_NAME=qwen3-vl-plus
MODEL_URL=https://dashscope.aliyuncs.com/compatible-mode/v1

# Embedding API (向量嵌入)
EMBEDDING_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
EMBEDDING_MODEL_NAME=text-embedding-v4
EMBEDDING_API_KEY=your_api_key
```

### 可选配置

```bash
# MySQL (Docker 部署时)
MYSQL_ROOT_PASSWORD=your_password
MYSQL_PASSWORD=your_password

# OCR 服务 (内网部署时)
DEEPSEEK_OCR_API_URL=http://192.168.x.x:8705/v1/ocr/pdf
MINERU_API_URL=http://192.168.x.x:10010/file_parse
```

## 项目结构

```
JY-RAG-3500/
├── frontend/                    # React 前端
│   ├── components/              # UI 组件
│   ├── src/                     # 源代码
│   ├── Dockerfile               # 前端 Docker 构建
│   └── nginx.conf               # Nginx 配置
├── backend/                     # Python 后端
│   ├── Information-Extraction/  # PDF 提取服务
│   │   └── unified/             # 统一提取接口
│   ├── Text_segmentation/       # 文本切分服务
│   ├── Database/                # 数据库服务
│   │   └── milvus_server/       # Milvus API
│   ├── chat/                    # 对话检索服务
│   ├── Dockerfile               # 后端 Docker 构建
│   └── docker-entrypoint.sh     # Docker 启动脚本
├── docker-compose.yml           # Docker 编排文件
├── .env.production              # 生产环境变量模板
└── README.md                    # 项目文档
```

## API 文档

### PDF 提取服务 (Port 3510)

```bash
# 上传 PDF 文件
POST /upload
Content-Type: multipart/form-data

# 健康检查
GET /health
```

### 文本切分服务 (Port 3511)

```bash
# 切分文本
POST /chunk
Content-Type: application/json
{"text": "...", "chunk_size": 500}

# 健康检查
GET /health
```

### Milvus API (Port 3512)

```bash
# 创建知识库
POST /collections
{"name": "kb_name", "description": "..."}

# 向量检索
POST /search
{"collection": "kb_name", "query": "...", "top_k": 5}

# 健康检查
GET /health
```

### 对话服务 (Port 3513)

```bash
# 发起对话
POST /chat
{"query": "...", "collection": "kb_name", "history": [...]}

# 健康检查
GET /health
```

## 常用命令

### Docker 操作

```bash
# 启动所有服务
docker compose up -d

# 停止所有服务
docker compose down

# 查看服务状态
docker compose ps

# 查看日志
docker compose logs -f [service_name]

# 重新构建
docker compose build --no-cache

# 清理数据卷 (慎用)
docker compose down -v
```

### 本地开发

```bash
# 后端
cd backend
./start_all_services.sh    # 启动
./stop_all_services.sh     # 停止
./status_services.sh       # 状态

# 前端
cd frontend
npm run dev                # 开发模式
npm run build              # 构建
npm run preview            # 预览构建结果
```

## 常见问题

### Q: Milvus 启动失败

检查 GPU 驱动和 NVIDIA Container Toolkit 是否正确安装:

```bash
# 验证 GPU 支持
docker run --rm --gpus all nvidia/cuda:11.8.0-base-ubuntu22.04 nvidia-smi
```

如果没有 GPU，可以使用 CPU 版本:

```yaml
# docker-compose.yml 中修改
milvus:
  image: milvusdb/milvus:v2.5.6  # 移除 -gpu 后缀
  # 删除 deploy.resources.reservations.devices 配置
```

### Q: 端口被占用

修改 `docker-compose.yml` 中的端口映射:

```yaml
ports:
  - "新端口:原端口"
```

### Q: 内存不足

Milvus 建议至少 8GB 内存。可以通过调整配置降低内存使用:

```yaml
milvus:
  environment:
    - MILVUS_MEM_LIMIT=4096mb
```

### Q: OCR 服务连接失败

确认内网 OCR 服务地址正确，并检查网络连通性:

```bash
curl http://192.168.x.x:8705/health
```

## 技术栈

**前端**
- React 18
- Vite
- TailwindCSS
- Radix UI

**后端**
- Python 3.9
- FastAPI
- LangChain

**数据库**
- Milvus (向量数据库)
- MySQL (元数据)

**部署**
- Docker & Docker Compose
- Nginx

## License

MIT License

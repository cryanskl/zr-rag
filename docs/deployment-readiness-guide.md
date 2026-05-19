# zr-rag 部署与可行性说明

本文档用于说明当前仓库已经修正的问题、仍不能直接完成的事项，以及下一步部署时应该怎么做。

## 当前状态

- GitHub public 仓库已创建：`https://github.com/cryanskl/zr-rag`
- 源码已推送到 `main` 分支。
- `.env`、日志、上传文件、OCR 输出、Milvus/MySQL 本地数据卷和私有样本文档已通过 `.gitignore` 排除。
- `start.sh`、`stop.sh` 和 `backend/Database/milvus_server/start_milvus.sh` 已改为避免误停 Docker 或其他项目进程。
- 代码中的硬编码 `sk-...` 样式密钥已替换为占位符。

## 之前不对的地方

### 1. 启动脚本会误关 Docker

旧版 `start.sh` 会直接 `kill` 占用 `3500`、`3510`、`3511`、`3512`、`3513` 的任意进程。若这些端口由 Docker 容器映射，容器端口代理可能被关闭，表现为 Docker 服务被停掉。

现在的行为是：只停止本项目 PID 文件记录的进程；如果端口被其他进程占用，只提示并退出。

### 2. Milvus 脚本会强制重建服务

旧版 `backend/Database/milvus_server/start_milvus.sh` 每次启动前都会执行 `docker-compose down`，这会停止该 compose 项目下的 Milvus、etcd、minio 和 attu。

现在的行为是：如果 `milvus-standalone` 已经运行，就跳过重启；否则才执行 `up -d`。

### 3. 仓库曾包含不适合公开上传的本地数据

本地数据库卷、上传文件、OCR 输出、日志和私有样本文档都不是源码。它们体积大，也可能包含隐私信息或机器状态，不能进入 public 仓库。

## 现在不能直接做的事及原因

### 1. 不能保证 clone 后零配置运行

原因：项目需要真实的 LLM API key、Embedding API key、模型地址、Milvus、MySQL，以及可选的 OCR/VLM 服务。仓库只能提供模板，不能提供你的本地密钥和内网服务。

### 2. 不能把本地数据库和上传历史同步到 GitHub

原因：这些是运行时数据，不是源码。公开上传会带来隐私风险，并且会显著增大仓库体积。

### 3. 不能保证 OCR 精确模式在任何机器都可用

原因：`docker-compose.yml` 中的 OCR/VLM 地址示例指向内网 IP。部署到新机器后，必须确认这些服务真实存在，或改成当前环境可访问的服务地址。

### 4. 不能保证 Docker 一次构建成功

原因：构建依赖 Docker 镜像源、npm/pip 网络、GPU/Milvus 镜像兼容性和本机资源。网络或镜像源异常时，需要切换镜像源或分服务排查。

## 推荐部署流程

### 1. 拉取代码

```bash
git clone https://github.com/cryanskl/zr-rag.git
cd zr-rag
```

### 2. 配置环境变量

```bash
cp .env.production .env
```

至少需要修改：

```bash
API_KEY=你的模型服务密钥
EMBEDDING_API_KEY=你的向量模型密钥
MYSQL_ROOT_PASSWORD=强密码
MYSQL_PASSWORD=强密码
```

如果使用外部 OCR/VLM 服务，还需要确认：

```bash
DEEPSEEK_OCR_API_URL=
MINERU_API_URL=
VLLM_SERVER_URL=
PADDLEOCR_VL_API_URL=
```

### 3. Docker 启动

```bash
docker compose build
docker compose up -d
docker compose ps
docker compose logs -f
```

默认服务端口：

| 服务 | 端口 | 用途 |
| --- | --- | --- |
| Frontend | `3500` | Web 界面 |
| PDF Extraction | `3510` | PDF/OCR 解析 |
| Text Chunker | `3511` | 文本切分 |
| Milvus API | `3512` | 向量库 API |
| Chat Service | `3513` | 对话检索 |
| Milvus | `19530` | 向量数据库 |
| MySQL | `3306` | 元数据数据库 |
| Attu | `8080` | Milvus 管理界面 |

### 4. 本地脚本启动

本地脚本适合开发调试：

```bash
./start.sh
```

如果端口被占用，脚本会提示占用进程，不会自动关闭 Docker 或其他项目。

## 部署前检查清单

- 已安装 Docker 和 Docker Compose。
- `.env` 已从 `.env.production` 复制并填写真实密钥。
- `3500`、`3510`、`3511`、`3512`、`3513`、`19530`、`3306`、`8080` 未被其他服务占用。
- 如果使用 GPU/Milvus GPU 版本，已安装 NVIDIA Driver 和 NVIDIA Container Toolkit。
- OCR/VLM 内网服务地址可从部署机器访问。
- `backend/output/`、`backend/logs/` 等目录只作为运行时目录，不提交到 Git。

## 常见问题

### 端口被占用

查看占用者：

```bash
lsof -i :3500
```

如果是其他项目或 Docker 容器，先确认是否能停，再手动处理。

### Milvus 不可用

查看容器状态：

```bash
docker compose ps milvus
docker compose logs -f milvus
```

确认 `etcd`、`minio`、`milvus` 都正常启动。

### 前端能打开但无法上传或对话

优先检查后端服务：

```bash
curl http://localhost:3510/health
curl http://localhost:3511/health
curl http://localhost:3512/health
curl http://localhost:3513/health
```

如果某个服务失败，查看对应容器或 `backend/logs/` 日志。

## 后续建议

- 将 OCR/VLM 服务地址从固定内网 IP 改成完全由 `.env` 控制。
- 为 Docker Compose 增加更明确的健康检查和启动依赖。
- 为关键后端接口增加自动化集成测试。
- 如果需要长期公开维护，补充 LICENSE、贡献规范和最小可运行示例数据。

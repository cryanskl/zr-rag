# JY-RAG-3500 项目部署问题总结

## 概述

本文档记录了在 Ubuntu 22.04 服务器上部署 JY-RAG-3500 项目时遇到的所有问题及其解决方案。

---

## 问题 1: NVIDIA GPU Docker 驱动错误

### 错误信息
```
Error response from daemon: could not select device driver "nvidia" with capabilities: [[gpu]]
```

### 原因
Docker 无法找到 NVIDIA GPU 驱动，系统缺少 NVIDIA Container Toolkit。

### 解决方案

**安装 NVIDIA Container Toolkit：**

```bash
# 添加 GPG key
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg

# 添加仓库
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | \
  sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | \
  sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list

# 更新并安装
sudo apt-get update
sudo apt-get install -y nvidia-container-toolkit

# 配置 Docker 运行时
sudo nvidia-ctk runtime configure --runtime=docker

# 重启 Docker
sudo systemctl restart docker
```

**验证安装：**
```bash
docker run --rm --gpus all nvidia/cuda:11.0.3-base-ubuntu20.04 nvidia-smi
```

---

## 问题 2: 前端 UI 组件 Import 路径带版本号

### 错误信息
```
error TS2307: Cannot find module '@radix-ui/react-accordion@1.2.3' or its corresponding type declarations.
error TS2307: Cannot find module 'lucide-react@0.487.0' or its corresponding type declarations.
```

### 原因
`components/ui/` 目录下的 shadcn/ui 组件文件中，import 语句错误地包含了版本号，例如：
```typescript
import * as AccordionPrimitive from "@radix-ui/react-accordion@1.2.3";
import { ChevronDownIcon } from "lucide-react@0.487.0";
```

### 解决方案

**批量修复双引号的 import：**
```bash
cd /opt/JY-RAG-3500/frontend

find components -type f \( -name "*.tsx" -o -name "*.ts" \) -exec sed -i -E \
  's/"(@radix-ui\/[^"]+)@[0-9.]+"/"\1"/g; 
   s/"(lucide-react)@[0-9.]+"/"\1"/g; 
   s/"(class-variance-authority)@[0-9.]+"/"\1"/g; 
   s/"(react-day-picker)@[0-9.]+"/"\1"/g; 
   s/"(embla-carousel-react)@[0-9.]+"/"\1"/g; 
   s/"(recharts)@[0-9.]+"/"\1"/g; 
   s/"(cmdk)@[0-9.]+"/"\1"/g; 
   s/"(vaul)@[0-9.]+"/"\1"/g; 
   s/"(react-hook-form)@[0-9.]+"/"\1"/g; 
   s/"(input-otp)@[0-9.]+"/"\1"/g; 
   s/"(react-resizable-panels)@[0-9.]+"/"\1"/g' {} +
```

**修复后的正确格式：**
```typescript
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { ChevronDownIcon } from "lucide-react";
```

---

## 问题 3: TypeScript 类型定义缺失

### 错误信息
```
error TS2551: Property 'collection_name' does not exist on type 'KnowledgeBase'. Did you mean 'collection_id'?
error TS2339: Property 'milvusApiUrl' does not exist on type 'UploadConfig'.
```

### 原因
`Chat.tsx` 中的 `KnowledgeBase` 接口缺少 `collection_name` 属性，`UploadDialog.tsx` 中的 `UploadConfig` 接口缺少 `milvusApiUrl` 属性。

### 解决方案

**修复 Chat.tsx - 添加 collection_name：**
```bash
sed -i 's/interface KnowledgeBase {/interface KnowledgeBase {\n  collection_name?: string;/' components/Chat.tsx
```

**修复 UploadDialog.tsx - 添加 milvusApiUrl：**
```bash
sed -i 's/interface UploadConfig {/interface UploadConfig {\n  milvusApiUrl?: string;/' components/UploadDialog.tsx
```

---

## 问题 4: TypeScript error 类型为 unknown

### 错误信息
```
error TS18046: 'error' is of type 'unknown'.
```

### 原因
TypeScript 严格模式下，catch 块中的 error 默认类型为 `unknown`，不能直接访问 `.message` 和 `.stack` 属性。

### 解决方案

```bash
sed -i "s/error\.message, error\.stack/(error as Error).message, (error as Error).stack/" components/UploadDialog.tsx
sed -i "s/'获取知识库列表失败: ' + error\.message/'获取知识库列表失败: ' + (error as Error).message/" components/UploadDialog.tsx
```

---

## 问题 5: tasks 变量未定义

### 错误信息
```
error TS2552: Cannot find name 'tasks'. Did you mean 'task'?
error TS7006: Parameter 't' implicitly has an 'any' type.
```

### 原因
`useUploadTasks()` hook 的解构中没有包含 `tasks` 变量。

### 解决方案

**添加 tasks 到解构：**
```bash
sed -i 's/const { addTask, updateTask, removeTask } = useUploadTasks();/const { tasks, addTask, updateTask, removeTask } = useUploadTasks();/' components/UploadDialog.tsx
```

**添加类型注解：**
```bash
sed -i 's/tasks\.find(t =>/tasks.find((t: any) =>/' components/UploadDialog.tsx
```

---

## 问题 6: Docker 构建缓存导致修改不生效

### 现象
本地文件已修改，但 Docker 构建时仍然报相同的错误。

### 原因
Docker 使用了缓存的构建层，没有读取最新的源文件。

### 解决方案

```bash
docker compose build --no-cache frontend
```

---

## 问题 7: Debian apt 源下载缓慢

### 现象
Docker 构建时从 `deb.debian.org` 下载依赖包非常慢。

### 解决方案

在 Dockerfile 中替换为阿里云镜像源：

```dockerfile
FROM python:3.9-slim

WORKDIR /app

# 替换为阿里云镜像源
RUN rm -f /etc/apt/sources.list.d/* && \
    echo "deb https://mirrors.aliyun.com/debian/ bookworm main contrib non-free non-free-firmware" > /etc/apt/sources.list && \
    echo "deb https://mirrors.aliyun.com/debian/ bookworm-updates main contrib non-free non-free-firmware" >> /etc/apt/sources.list && \
    echo "deb https://mirrors.aliyun.com/debian-security/ bookworm-security main contrib non-free non-free-firmware" >> /etc/apt/sources.list

# 安装系统依赖
RUN apt-get update && apt-get install -y \
    build-essential \
    libpq-dev \
    curl \
    poppler-utils \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
```

---

## 问题 8: 前端 API 地址硬编码为 localhost

### 错误信息
```
GET http://localhost:3512/stats/all net::ERR_CONNECTION_REFUSED
获取统计数据失败: TypeError: Failed to fetch
```

### 原因
前端代码中 `src/api/config.ts` 文件硬编码了 `localhost` 作为 API 地址，导致从远程浏览器访问时无法连接到后端服务。

### 问题文件位置
- `frontend/src/api/config.ts`
- `frontend/src/config.ts`（fallback 值）

### 解决方案

**方法 1：修改硬编码地址（推荐用于固定 IP 部署）**

```bash
cd /opt/JY-RAG-3500/frontend

# 替换所有 localhost 为服务器 IP
sed -i "s|http://localhost:3510|http://192.168.16.66:3510|g" src/api/config.ts
sed -i "s|http://localhost:3511|http://192.168.16.66:3511|g" src/api/config.ts
sed -i "s|http://localhost:3512|http://192.168.16.66:3512|g" src/api/config.ts
sed -i "s|http://localhost:3513|http://192.168.16.66:3513|g" src/api/config.ts

# 验证修改
grep -n "localhost" src/api/config.ts
```

**方法 2：配置环境变量（推荐用于多环境部署）**

修改 `frontend/.env` 文件：
```properties
# API 服务地址配置
VITE_MILVUS_API_URL=http://192.168.16.66:3512
VITE_CHAT_API_URL=http://192.168.16.66:3513
VITE_EXTRACTION_API_URL=http://192.168.16.66:3510
VITE_CHUNK_API_URL=http://192.168.16.66:3511
```

**注意**：Vite 环境变量在**构建时**注入，修改后必须重新构建：

```bash
docker compose build --no-cache frontend
docker compose up -d frontend
```

### 验证修复

```bash
# 检查构建后的 JS 文件中的地址
docker exec -it rag-frontend sh -c "grep -o 'http://[^\"]*:351[0-3]' /usr/share/nginx/html/assets/*.js | head -10"
```

正确输出应该显示服务器 IP 而不是 localhost：
```
/usr/share/nginx/html/assets/index-xxx.js:http://192.168.16.66:3512
```

---

## 问题 9: 浏览器缓存导致旧代码仍在运行

### 现象
前端已重新构建，但浏览器仍然请求 `localhost` 地址。

### 原因
浏览器缓存了旧的 JavaScript 文件。

### 解决方案

**方法 1：强制刷新**
- Windows/Linux: `Ctrl + Shift + R`
- Mac: `Cmd + Shift + R`

**方法 2：清空缓存并硬性重新加载**
1. 打开开发者工具 (F12)
2. 右键点击刷新按钮
3. 选择"清空缓存并硬性重新加载"

**方法 3：使用隐身/无痕模式**
用浏览器的隐身模式打开页面测试，可以避免缓存问题。

**方法 4：禁用缓存（开发调试时）**
1. 打开开发者工具 (F12)
2. 切换到 Network 标签
3. 勾选 "Disable cache"

---

## 问题 10: NVIDIA Container Toolkit 安装后未配置 Docker 运行时

### 错误信息
```
Error response from daemon: could not select device driver "nvidia" with capabilities: [[gpu]]
```

### 原因
虽然安装了 NVIDIA Container Toolkit，但没有配置 Docker 使用它。

### 解决方案

```bash
# 配置 Docker 运行时
sudo nvidia-ctk runtime configure --runtime=docker

# 重启 Docker
sudo systemctl restart docker

# 重新启动服务
docker compose up -d
```

---

## 问题 11: 后端 .env 中 Milvus 地址配置错误

### 问题描述
后端 `.env` 文件中 `MILVUS_HOST=localhost`，在 Docker 容器内 `localhost` 指向容器自身而非 Milvus 容器。

### 解决方案

修改 `backend/.env`：
```bash
# 改成 Docker 服务名
sed -i 's/MILVUS_HOST=localhost/MILVUS_HOST=milvus/' /opt/JY-RAG-3500/backend/.env
```

或者：
```properties
MILVUS_HOST=milvus
```

### 说明
- `0.0.0.0` 作为监听地址是正确的（表示接受所有网络接口的连接）
- `localhost` 作为连接地址在 Docker 容器内是错误的

---

## 快速修复脚本

将以下脚本保存为 `fix-all.sh`，一键修复所有问题：

```bash
#!/bin/bash

# 设置服务器 IP（根据实际情况修改）
SERVER_IP="192.168.16.66"

echo "=========================================="
echo "JY-RAG-3500 部署问题一键修复脚本"
echo "服务器 IP: $SERVER_IP"
echo "=========================================="

cd /opt/JY-RAG-3500/frontend

echo ""
echo "=== 1. 修复 UI 组件 import 版本号 ==="
find components -type f \( -name "*.tsx" -o -name "*.ts" \) -exec sed -i -E \
  's/"(@radix-ui\/[^"]+)@[0-9.]+"/"\1"/g; 
   s/"(lucide-react)@[0-9.]+"/"\1"/g; 
   s/"(class-variance-authority)@[0-9.]+"/"\1"/g; 
   s/"(react-day-picker)@[0-9.]+"/"\1"/g; 
   s/"(embla-carousel-react)@[0-9.]+"/"\1"/g; 
   s/"(recharts)@[0-9.]+"/"\1"/g; 
   s/"(cmdk)@[0-9.]+"/"\1"/g; 
   s/"(vaul)@[0-9.]+"/"\1"/g; 
   s/"(react-hook-form)@[0-9.]+"/"\1"/g; 
   s/"(input-otp)@[0-9.]+"/"\1"/g; 
   s/"(react-resizable-panels)@[0-9.]+"/"\1"/g' {} +
echo "完成"

echo ""
echo "=== 2. 修复 Chat.tsx 类型定义 ==="
sed -i 's/interface KnowledgeBase {/interface KnowledgeBase {\n  collection_name?: string;/' components/Chat.tsx
echo "完成"

echo ""
echo "=== 3. 修复 UploadDialog.tsx ==="
# 添加 milvusApiUrl
sed -i 's/interface UploadConfig {/interface UploadConfig {\n  milvusApiUrl?: string;/' components/UploadDialog.tsx

# 修复 error 类型
sed -i "s/error\.message, error\.stack/(error as Error).message, (error as Error).stack/" components/UploadDialog.tsx
sed -i "s/'获取知识库列表失败: ' + error\.message/'获取知识库列表失败: ' + (error as Error).message/" components/UploadDialog.tsx

# 修复 tasks 变量
sed -i 's/const { addTask, updateTask, removeTask } = useUploadTasks();/const { tasks, addTask, updateTask, removeTask } = useUploadTasks();/' components/UploadDialog.tsx
sed -i 's/tasks\.find(t =>/tasks.find((t: any) =>/' components/UploadDialog.tsx
echo "完成"

echo ""
echo "=== 4. 修复 API 地址硬编码 ==="
sed -i "s|http://localhost:3510|http://${SERVER_IP}:3510|g" src/api/config.ts
sed -i "s|http://localhost:3511|http://${SERVER_IP}:3511|g" src/api/config.ts
sed -i "s|http://localhost:3512|http://${SERVER_IP}:3512|g" src/api/config.ts
sed -i "s|http://localhost:3513|http://${SERVER_IP}:3513|g" src/api/config.ts
echo "完成"

echo ""
echo "=== 5. 更新前端 .env 文件 ==="
cat > .env << EOF
# API 服务地址配置
VITE_MILVUS_API_URL=http://${SERVER_IP}:3512
VITE_CHAT_API_URL=http://${SERVER_IP}:3513
VITE_EXTRACTION_API_URL=http://${SERVER_IP}:3510
VITE_CHUNK_API_URL=http://${SERVER_IP}:3511
EOF
echo "完成"

echo ""
echo "=== 6. 修复后端 Milvus 连接地址 ==="
cd /opt/JY-RAG-3500/backend
sed -i 's/MILVUS_HOST=localhost/MILVUS_HOST=milvus/' .env 2>/dev/null || true
echo "完成"

echo ""
echo "=========================================="
echo "所有修复完成！"
echo ""
echo "下一步操作："
echo "1. 重新构建: docker compose build --no-cache"
echo "2. 重启服务: docker compose up -d"
echo "3. 强制刷新浏览器: Ctrl+Shift+R"
echo "=========================================="
```

---

## 部署检查清单

### 系统环境
- [ ] Ubuntu 22.04 或兼容系统
- [ ] Docker 和 Docker Compose 已安装
- [ ] NVIDIA 驱动已安装（如需 GPU）

### NVIDIA GPU 支持
- [ ] NVIDIA Container Toolkit 已安装
- [ ] Docker 运行时已配置：`sudo nvidia-ctk runtime configure --runtime=docker`
- [ ] Docker 已重启：`sudo systemctl restart docker`
- [ ] GPU 测试通过：`docker run --rm --gpus all nvidia/cuda:11.0.3-base-ubuntu20.04 nvidia-smi`

### 前端修复
- [ ] UI 组件 import 版本号已移除
- [ ] TypeScript 类型定义已补全
- [ ] API 地址硬编码已修改为服务器 IP
- [ ] `.env` 文件已配置正确的 API 地址
- [ ] Docker 镜像已重新构建（使用 --no-cache）

### 后端配置
- [ ] `MILVUS_HOST` 设置为 `milvus`（Docker 服务名）
- [ ] 所有端口正确映射

### 部署验证
- [ ] 所有容器正常启动：`docker compose ps`
- [ ] 后端健康检查通过：`curl http://服务器IP:3512/stats/all`
- [ ] 前端可访问：`http://服务器IP:3500`
- [ ] 浏览器缓存已清除（Ctrl+Shift+R）

---

## 常用命令

```bash
# 查看容器状态
docker compose ps -a

# 查看所有日志
docker compose logs -f

# 查看特定服务日志
docker compose logs -f backend
docker compose logs -f frontend

# 重新构建所有服务
docker compose build --no-cache

# 重新构建单个服务
docker compose build --no-cache frontend
docker compose build --no-cache backend

# 启动所有服务
docker compose up -d

# 重启单个服务
docker compose restart frontend

# 停止所有服务
docker compose down

# 测试后端 API
curl http://192.168.16.66:3512/stats/all

# 测试 GPU
docker run --rm --gpus all nvidia/cuda:11.0.3-base-ubuntu20.04 nvidia-smi

# 进入容器调试
docker exec -it rag-frontend sh
docker exec -it rag-backend bash

# 检查前端构建后的 API 地址
docker exec -it rag-frontend sh -c "grep -o 'http://[^\"]*:351[0-3]' /usr/share/nginx/html/assets/*.js | head -10"

# 检查端口监听
sudo netstat -tlnp | grep -E "351[0-3]"
```

---

## 问题排查流程

```
前端无法连接后端？
        │
        ▼
┌─────────────────────────────────────┐
│ 1. 检查后端是否运行                   │
│    docker compose ps                │
│    curl http://服务器IP:3512/stats/all │
└─────────────────────────────────────┘
        │
        ▼ 后端正常
┌─────────────────────────────────────┐
│ 2. 检查前端请求地址                   │
│    浏览器 F12 → Network → 查看请求URL │
└─────────────────────────────────────┘
        │
        ▼ 地址是 localhost
┌─────────────────────────────────────┐
│ 3. 检查构建后的 JS 文件               │
│    docker exec -it rag-frontend \   │
│    sh -c "grep 'localhost' \        │
│    /usr/share/nginx/html/assets/*.js"│
└─────────────────────────────────────┘
        │
        ▼ 还是 localhost
┌─────────────────────────────────────┐
│ 4. 修复源码并重新构建                 │
│    修改 src/api/config.ts           │
│    修改 frontend/.env               │
│    docker compose build --no-cache  │
└─────────────────────────────────────┘
        │
        ▼ 地址正确但仍失败
┌─────────────────────────────────────┐
│ 5. 清除浏览器缓存                    │
│    Ctrl+Shift+R 强制刷新            │
│    或使用隐身模式测试                │
└─────────────────────────────────────┘
```

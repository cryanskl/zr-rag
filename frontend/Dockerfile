# 构建阶段
FROM node:18-alpine AS builder

WORKDIR /app

# 接收构建时环境变量
ARG VITE_MILVUS_API_URL
ARG VITE_CHAT_API_URL
ARG VITE_EXTRACTION_API_URL
ARG VITE_CHUNK_API_URL

# 设置环境变量供 Vite 构建使用
ENV VITE_MILVUS_API_URL=${VITE_MILVUS_API_URL}
ENV VITE_CHAT_API_URL=${VITE_CHAT_API_URL}
ENV VITE_EXTRACTION_API_URL=${VITE_EXTRACTION_API_URL}
ENV VITE_CHUNK_API_URL=${VITE_CHUNK_API_URL}

# 复制 package 文件
COPY package*.json ./

# 安装依赖
RUN npm ci

# 复制源代码
COPY . .

# 构建应用
RUN npm run build

# 生产阶段
FROM nginx:alpine

# 复制构建产物
COPY --from=builder /app/dist /usr/share/nginx/html

# 复制 nginx 配置
COPY nginx.conf /etc/nginx/conf.d/default.conf

# 暴露端口
EXPOSE 3500

# 启动 nginx
CMD ["nginx", "-g", "daemon off;"]

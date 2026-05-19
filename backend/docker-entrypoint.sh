#!/bin/bash

# RAG系统 Docker 启动脚本
# 启动所有后端服务

set -e

echo "========================================="
echo "Starting Multimodal RAG Backend Services"
echo "========================================="

# 创建必要目录
mkdir -p /app/logs /app/pids /app/output/uploads /app/output/extraction_results /app/mineru_visualizations

# 函数: 启动服务
start_service() {
    local service_name=$1
    local service_path=$2
    local service_file=$3
    local port=$4

    echo "Starting ${service_name} on port ${port}..."

    cd "/app/${service_path}"
    python "${service_file}" > "/app/logs/${service_name}.log" 2>&1 &
    local pid=$!
    echo $pid > "/app/pids/${service_name}.pid"

    # 等待服务启动
    sleep 3

    if ps -p $pid > /dev/null; then
        echo "  [OK] ${service_name} started (PID: $pid)"
    else
        echo "  [FAILED] ${service_name} failed to start"
        echo "  Check logs: /app/logs/${service_name}.log"
        cat "/app/logs/${service_name}.log" | tail -20
    fi

    cd /app
}

# 1. 启动 PDF 提取服务
start_service "pdf_extraction" \
    "Information-Extraction/unified" \
    "unified_pdf_extraction_service.py" \
    "3510"

# 2. 启动文本切分服务
start_service "chunker" \
    "Text_segmentation" \
    "markdown_chunker_api.py" \
    "3511"

# 3. 启动向量数据库服务
start_service "milvus_api" \
    "Database/milvus_server" \
    "milvus_api.py" \
    "3512"

# 4. 启动对话检索服务
start_service "chat" \
    "chat" \
    "kb_chat.py" \
    "3513"

echo ""
echo "========================================="
echo "All services started!"
echo "========================================="
echo ""
echo "Service endpoints:"
echo "  - PDF Extraction:  http://localhost:3510"
echo "  - Text Chunker:    http://localhost:3511"
echo "  - Milvus API:      http://localhost:3512"
echo "  - Chat Service:    http://localhost:3513"
echo ""
echo "Logs directory: /app/logs/"
echo ""

# 保持容器运行并监控日志
echo "Tailing all service logs..."
tail -f /app/logs/*.log

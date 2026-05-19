#!/bin/bash

# JY-RAG-3500 智能一键启动 (Docker Compose)
# 自动检测 GPU 环境，选择对应的 Milvus 镜像

set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo -e "${CYAN}========================================${NC}"
echo -e "${CYAN}  JY-RAG-3500 Docker 一键启动${NC}"
echo -e "${CYAN}========================================${NC}\n"

# ============ 检查 Docker ============
echo -e "${BLUE}[1/3] 检查环境...${NC}\n"

if ! docker info > /dev/null 2>&1; then
    echo -e "${RED}  Docker 未运行，请先启动 Docker Desktop${NC}"
    exit 1
fi
echo -e "${GREEN}  Docker 正在运行${NC}"

if ! docker compose version > /dev/null 2>&1; then
    echo -e "${RED}  Docker Compose 不可用${NC}"
    exit 1
fi
echo -e "${GREEN}  Docker Compose 可用${NC}"

# ============ 检测 GPU 环境 ============
echo ""
echo -e "${BLUE}[2/3] 检测运行环境...${NC}\n"

COMPOSE_FILES="-f docker-compose.yml"
GPU_MODE="cpu"

if command -v nvidia-smi &> /dev/null && nvidia-smi &> /dev/null; then
    GPU_MODE="gpu"
    COMPOSE_FILES="-f docker-compose.yml -f docker-compose.gpu.yml"
    GPU_INFO=$(nvidia-smi --query-gpu=name --format=csv,noheader 2>/dev/null | head -1)
    echo -e "${GREEN}  检测到 NVIDIA GPU: ${GPU_INFO}${NC}"
    echo -e "${GREEN}  使用 GPU 版 Milvus (v2.5.6-gpu)${NC}"
else
    ARCH=$(uname -m)
    OS=$(uname -s)
    echo -e "${YELLOW}  未检测到 NVIDIA GPU${NC}"
    echo -e "${YELLOW}  系统: ${OS} ${ARCH}${NC}"
    echo -e "${GREEN}  使用 CPU 版 Milvus (v2.5.6)${NC}"
fi

# ============ 检查 .env 配置 ============
if [ ! -f ".env" ]; then
    # 尝试从 backend/.env 提取 docker-compose 所需的环境变量
    if [ -f "backend/.env" ]; then
        echo ""
        echo -e "${YELLOW}  根目录无 .env，从 backend/.env 自动生成...${NC}"
        grep -E "^(API_KEY|MODEL_NAME|MODEL_URL|EMBEDDING_URL|EMBEDDING_MODEL_NAME|EMBEDDING_API_KEY)=" backend/.env > .env
        # 添加 MySQL 默认密码
        echo "MYSQL_ROOT_PASSWORD=root123" >> .env
        echo "MYSQL_PASSWORD=rag123" >> .env
        echo -e "${GREEN}  已生成 .env 文件${NC}"
    elif [ -f ".env.production" ]; then
        echo ""
        echo -e "${YELLOW}  未找到 .env 文件，从 .env.production 模板创建${NC}"
        cp .env.production .env
        echo -e "${YELLOW}  请编辑 .env 填入实际的 API 密钥，然后重新运行此脚本${NC}"
        exit 1
    else
        echo -e "${RED}  未找到 .env 或 backend/.env，请先配置环境变量${NC}"
        exit 1
    fi
fi

# ============ 启动服务 ============
echo ""
echo -e "${BLUE}[3/3] 启动所有服务 (${GPU_MODE} 模式)...${NC}\n"

echo -e "${YELLOW}  拉取镜像（首次可能较慢）...${NC}"
docker compose ${COMPOSE_FILES} pull --ignore-pull-failures 2>/dev/null || true

echo -e "${YELLOW}  构建应用镜像...${NC}"
docker compose ${COMPOSE_FILES} build

echo -e "${YELLOW}  启动容器...${NC}"
docker compose ${COMPOSE_FILES} up -d

# ============ 等待健康检查 ============
echo ""
echo -e "${BLUE}等待服务就绪...${NC}\n"

wait_for_service() {
    local name=$1
    local url=$2
    local max_wait=$3

    printf "  %-20s" "${name}..."
    for i in $(seq 1 $max_wait); do
        if curl -sf "$url" > /dev/null 2>&1; then
            echo -e "${GREEN}就绪${NC}"
            return 0
        fi
        sleep 2
    done
    echo -e "${YELLOW}超时（服务可能仍在启动中）${NC}"
    return 1
}

wait_for_service "Milvus"   "http://localhost:9091/healthz" 30
wait_for_service "PDF提取"  "http://localhost:3510/health"  30
wait_for_service "文本切分"  "http://localhost:3511/health"  15
wait_for_service "向量数据库" "http://localhost:3512/health"  15
wait_for_service "对话服务"  "http://localhost:3513/health"  15

# ============ 完成 ============
echo ""
echo -e "${CYAN}========================================${NC}"
echo -e "${GREEN}  启动完成！(${GPU_MODE} 模式)${NC}"
echo -e "${CYAN}========================================${NC}\n"

echo -e "${YELLOW}服务地址:${NC}"
echo -e "  前端:         ${GREEN}http://localhost:3500${NC}"
echo -e "  PDF提取:      http://localhost:3510"
echo -e "  文本切分:      http://localhost:3511"
echo -e "  向量数据库:    http://localhost:3512"
echo -e "  对话服务:      http://localhost:3513"
echo -e "  Attu管理界面:  http://localhost:8080"

echo ""
echo -e "${YELLOW}常用命令:${NC}"
echo -e "  查看状态:  ${GREEN}docker compose ps${NC}"
echo -e "  查看日志:  ${GREEN}docker compose logs -f${NC}"
echo -e "  停止服务:  ${GREEN}docker compose down${NC}"
echo -e "  重启服务:  ${GREEN}docker compose restart${NC}"

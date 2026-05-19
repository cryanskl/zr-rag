#!/bin/bash

# JY-RAG-3500 - 一键启动前后端服务
# 前端端口: 3500
# 后端端口: 3510-3513

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

# 获取脚本所在目录
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

echo -e "${CYAN}========================================${NC}"
echo -e "${CYAN}🚀 JY-RAG-3500 一键启动${NC}"
echo -e "${CYAN}========================================${NC}\n"

# ============ 清理旧进程 ============
echo -e "${BLUE}[0/3] 清理旧进程...${NC}\n"

# 只清理本项目上次启动时记录的进程，避免误杀 Docker 或其他项目进程。
for pid_file in "$SCRIPT_DIR/backend/pids"/*.pid; do
    if [ -f "$pid_file" ]; then
        pid=$(cat "$pid_file")
        name=$(basename "$pid_file" .pid)
        if ps -p "$pid" > /dev/null 2>&1; then
            kill "$pid" 2>/dev/null || true
            echo -e "${YELLOW}  清理 ${name} (PID: $pid)${NC}"
        fi
        rm -f "$pid_file"
    fi
done

# 对没有 PID 文件的旧本项目服务做兜底清理；不再按端口 kill 任意进程。
pkill -f "$SCRIPT_DIR/backend/Information-Extraction/unified/unified_pdf_extraction_service.py" 2>/dev/null && echo -e "${YELLOW}  清理 PDF提取服务${NC}" || true
pkill -f "$SCRIPT_DIR/backend/Text_segmentation/markdown_chunker_api.py" 2>/dev/null && echo -e "${YELLOW}  清理 文本切分服务${NC}" || true
pkill -f "$SCRIPT_DIR/backend/Database/milvus_server/milvus_api.py" 2>/dev/null && echo -e "${YELLOW}  清理 向量数据库服务${NC}" || true
pkill -f "$SCRIPT_DIR/backend/chat/kb_chat.py" 2>/dev/null && echo -e "${YELLOW}  清理 对话检索服务${NC}" || true
pkill -f "$SCRIPT_DIR/frontend/node_modules/.bin/vite" 2>/dev/null && echo -e "${YELLOW}  清理 前端服务${NC}" || true

sleep 1

# 如果关键端口被其他进程占用，直接提示并退出，避免误关闭 Docker 容器。
for port in 3500 3510 3511 3512 3513; do
    occupied_pid=$(lsof -Pi :${port} -sTCP:LISTEN -t 2>/dev/null || true)
    if [ -n "$occupied_pid" ]; then
        echo -e "${RED}  ❌ 端口 ${port} 已被占用，未自动关闭占用进程${NC}"
        lsof -Pi :${port} -sTCP:LISTEN 2>/dev/null | sed 's/^/    /'
        echo -e "${YELLOW}  请先手动停止占用该端口的服务，或调整本项目端口配置后再启动。${NC}"
        exit 1
    fi
done

echo -e "${GREEN}✓ 旧进程清理完成${NC}\n"

# ============ 检查依赖服务 ============
echo -e "${BLUE}[1/4] 检查依赖服务...${NC}\n"

# 检查 Docker 是否运行
echo -e "${YELLOW}  检查 Docker...${NC}"
if ! docker info > /dev/null 2>&1; then
    echo -e "${RED}    ❌ Docker 未运行${NC}"
    echo -e "${YELLOW}    请先启动 Docker Desktop，然后重新运行此脚本${NC}"
    exit 1
else
    echo -e "${GREEN}    ✓ Docker 正在运行${NC}"
fi

# 检查 Milvus 容器是否启动
echo -e "${YELLOW}  检查 Milvus 容器...${NC}"
if ! docker ps | grep -q "milvus-standalone"; then
    echo -e "${RED}    ❌ Milvus 容器未启动${NC}"
    echo -e "${YELLOW}    是否自动启动 Milvus? (y/n)${NC}"
    read -t 10 -n 1 auto_start
    echo ""
    
    if [[ "$auto_start" == "y" || "$auto_start" == "Y" ]]; then
        echo -e "${BLUE}    启动 Milvus...${NC}"
        cd "$SCRIPT_DIR/backend/Database/milvus_server"
        bash start_milvus.sh
        if [ $? -ne 0 ]; then
            echo -e "${RED}    ❌ Milvus 启动失败${NC}"
            exit 1
        fi
        cd "$SCRIPT_DIR/backend"
    else
        echo -e "${YELLOW}    请手动启动 Milvus:${NC}"
        echo -e "${GREEN}      cd backend/Database/milvus_server${NC}"
        echo -e "${GREEN}      bash start_milvus.sh${NC}"
        exit 1
    fi
else
    echo -e "${GREEN}    ✓ Milvus 容器正在运行${NC}"
fi

# 检查 Milvus 服务是否可连接
echo -e "${YELLOW}  检查 Milvus 服务连接...${NC}"
if ! curl -f http://localhost:9091/healthz > /dev/null 2>&1; then
    echo -e "${RED}    ⚠️  Milvus 服务不可用 (端口 19530)${NC}"
    echo -e "${YELLOW}    Milvus 可能正在启动中，请稍候...${NC}"
    
    for i in {1..15}; do
        sleep 2
        if curl -f http://localhost:9091/healthz > /dev/null 2>&1; then
            echo -e "${GREEN}    ✓ Milvus 服务已就绪${NC}"
            break
        fi
        echo -e "${YELLOW}    等待中... ($i/15)${NC}"
        
        if [ $i -eq 15 ]; then
            echo -e "${RED}    ❌ Milvus 服务启动超时${NC}"
            echo -e "${YELLOW}    请检查 Milvus 日志:${NC}"
            echo -e "${GREEN}      docker logs milvus-standalone${NC}"
            exit 1
        fi
    done
else
    echo -e "${GREEN}    ✓ Milvus 服务可连接 (localhost:19530)${NC}"
fi

echo -e "${GREEN}✓ 所有依赖服务检查通过${NC}\n"

# ============ 后端服务 ============
echo -e "${BLUE}[2/4] 启动后端服务...${NC}\n"

cd "$SCRIPT_DIR/backend"

# 检查Python环境
if [ -f "$SCRIPT_DIR/backend/venv/bin/python" ]; then
    PYTHON_CMD="$SCRIPT_DIR/backend/venv/bin/python"
    echo -e "${GREEN}✓ 使用虚拟环境: backend/venv${NC}"
elif command -v python3 &> /dev/null; then
    PYTHON_CMD="python3"
    echo -e "${YELLOW}⚠️  使用系统Python${NC}"
else
    echo -e "${RED}❌ 未找到Python${NC}"
    exit 1
fi

# 创建目录
mkdir -p logs pids

# 清空旧日志
> logs/pdf_extraction.log
> logs/chunker.log
> logs/milvus_api.log
> logs/chat.log
> logs/frontend.log

# 函数: 启动后端服务
start_backend_service() {
    local name=$1
    local path=$2
    local file=$3
    local port=$4
    local pid_file="pids/${name}.pid"
    local log_file="logs/${name}.log"
    
    echo -e "${YELLOW}  启动 ${name} (端口 ${port})...${NC}"
    
    if [ ! -f "${path}/${file}" ]; then
        echo -e "${RED}    ❌ 文件不存在: ${path}/${file}${NC}"
        return 1
    fi
    
    cd "${path}"
    nohup $PYTHON_CMD "${file}" > "$SCRIPT_DIR/backend/${log_file}" 2>&1 &
    local pid=$!
    echo $pid > "$SCRIPT_DIR/backend/${pid_file}"
    
    sleep 2
    
    if ps -p $pid > /dev/null 2>&1; then
        echo -e "${GREEN}    ✓ ${name} 已启动 (PID: $pid)${NC}"
    else
        echo -e "${RED}    ❌ ${name} 启动失败${NC}"
        echo -e "${RED}    错误日志:${NC}"
        tail -5 "$SCRIPT_DIR/backend/${log_file}" 2>/dev/null | sed 's/^/      /'
        return 1
    fi
    
    cd "$SCRIPT_DIR/backend"
}

# 启动后端服务（端口 3510-3513）
start_backend_service "pdf_extraction" "Information-Extraction/unified" "unified_pdf_extraction_service.py" "3510" || true
start_backend_service "chunker" "Text_segmentation" "markdown_chunker_api.py" "3511" || true
start_backend_service "milvus_api" "Database/milvus_server" "milvus_api.py" "3512" || true
start_backend_service "chat" "chat" "kb_chat.py" "3513" || true

echo ""

# ============ 前端服务 ============
echo -e "${BLUE}[3/4] 启动前端服务...${NC}\n"

cd "$SCRIPT_DIR/frontend"

# 检查 node_modules
if [ ! -d "node_modules" ]; then
    echo -e "${YELLOW}  安装前端依赖...${NC}"
    npm install
fi

echo -e "${YELLOW}  启动前端 (端口 3500)...${NC}"
nohup npm run dev > "$SCRIPT_DIR/backend/logs/frontend.log" 2>&1 &
FRONTEND_PID=$!
echo $FRONTEND_PID > "$SCRIPT_DIR/backend/pids/frontend.pid"

sleep 3

if ps -p $FRONTEND_PID > /dev/null 2>&1; then
    echo -e "${GREEN}    ✓ 前端已启动 (PID: $FRONTEND_PID)${NC}"
else
    echo -e "${RED}    ❌ 前端启动失败${NC}"
    echo -e "${RED}    错误日志:${NC}"
    tail -5 "$SCRIPT_DIR/backend/logs/frontend.log" 2>/dev/null | sed 's/^/      /'
fi

# ============ 完成 ============
cd "$SCRIPT_DIR"

echo -e "\n${CYAN}========================================${NC}"
echo -e "${GREEN}✅ 所有服务启动完成！${NC}"
echo -e "${CYAN}========================================${NC}\n"

echo -e "${YELLOW}服务地址:${NC}"
echo -e "  🌐 前端:           ${GREEN}http://localhost:3500${NC}"
echo -e "  📄 PDF提取服务:    http://localhost:3510"
echo -e "  ✂️  文本切分服务:    http://localhost:3511"
echo -e "  🗄️  向量数据库服务:  http://localhost:3512"
echo -e "  💬 对话检索服务:    http://localhost:3513"

echo -e "\n${YELLOW}常用命令:${NC}"
echo -e "  停止服务: ${GREEN}./stop.sh${NC}"
echo -e "  单独查看日志: ${GREEN}tail -f backend/logs/chat.log${NC}"

# ============ 实时日志 ============
echo -e "\n${CYAN}========================================${NC}"
echo -e "${BLUE}[4/4] 实时日志输出 (Ctrl+C 退出)${NC}"
echo -e "${CYAN}========================================${NC}\n"

# 使用 tail -f 同时监控所有日志，并添加颜色标记
tail -f backend/logs/*.log 2>/dev/null | while read line; do
    # 根据日志内容添加颜色
    if echo "$line" | grep -qiE "error|exception|failed|traceback"; then
        echo -e "${RED}${line}${NC}"
    elif echo "$line" | grep -qiE "warning|warn"; then
        echo -e "${YELLOW}${line}${NC}"
    elif echo "$line" | grep -qiE "success|started|complete|启动"; then
        echo -e "${GREEN}${line}${NC}"
    elif echo "$line" | grep -qiE "info|ready|listening"; then
        echo -e "${BLUE}${line}${NC}"
    else
        echo "$line"
    fi
done

#!/bin/bash

# JY-RAG-3500 - 停止所有服务

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m'

SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"

echo -e "${CYAN}========================================${NC}"
echo -e "${CYAN}🛑 停止 JY-RAG-3500 所有服务${NC}"
echo -e "${CYAN}========================================${NC}\n"

# 停止后端服务
for pid_file in "$SCRIPT_DIR/backend/pids"/*.pid; do
    if [ -f "$pid_file" ]; then
        pid=$(cat "$pid_file")
        name=$(basename "$pid_file" .pid)
        if ps -p $pid > /dev/null 2>&1; then
            kill $pid 2>/dev/null
            echo -e "${GREEN}✓ 已停止 ${name} (PID: $pid)${NC}"
        else
            echo -e "${YELLOW}⚠️  ${name} 未运行${NC}"
        fi
        rm -f "$pid_file"
    fi
done

# 不按端口强制 kill，避免误停止 Docker 或其他项目进程。
for port in 3500 3510 3511 3512 3513; do
    if lsof -Pi :${port} -sTCP:LISTEN -t >/dev/null 2>&1; then
        echo -e "${YELLOW}⚠️  端口 ${port} 仍被占用，未自动关闭非本脚本管理的进程${NC}"
    fi
done

echo -e "\n${GREEN}✅ 所有服务已停止${NC}\n"

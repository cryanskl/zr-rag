#!/bin/bash

# RAG系统 - 启动所有服务脚本
# 包含: PDF提取、文本切分、向量数据库、对话检索

set -e  # 遇到错误立即退出

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# 获取脚本所在目录
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
cd "$SCRIPT_DIR"

# 创建必要的目录
mkdir -p logs
mkdir -p pids

echo -e "${BLUE}========================================${NC}"
echo -e "${BLUE}🚀 启动多模态RAG系统所有服务${NC}"
echo -e "${BLUE}========================================${NC}\n"

# 检查并激活Conda虚拟环境
if [ -f "/root/anaconda3/envs/vlm_rag/bin/python" ]; then
    PYTHON_CMD="/root/anaconda3/envs/vlm_rag/bin/python"
    echo -e "${GREEN}✓ 使用Conda虚拟环境: vlm_rag${NC}"
elif command -v python3 &> /dev/null; then
    PYTHON_CMD="python3"
    echo -e "${YELLOW}⚠️  使用系统Python (可能缺少依赖)${NC}"
elif command -v python &> /dev/null; then
    PYTHON_CMD="python"
    echo -e "${YELLOW}⚠️  使用系统Python (可能缺少依赖)${NC}"
else
    echo -e "${RED}❌ 错误: 未找到Python${NC}"
    exit 1
fi

echo -e "${YELLOW}Python路径: $PYTHON_CMD${NC}\n"

# 函数: 启动服务
start_service() {
    local service_name=$1
    local service_path=$2
    local service_file=$3
    local port=$4
    local pid_file="pids/${service_name}.pid"
    local log_file="logs/${service_name}.log"
    
    echo -e "${YELLOW}启动 ${service_name} (端口 ${port})...${NC}"
    
    # 检查服务文件是否存在
    if [ ! -f "${service_path}/${service_file}" ]; then
        echo -e "${RED}  ❌ 错误: 文件不存在 ${service_path}/${service_file}${NC}"
        return 1
    fi
    
    # 检查端口是否被占用
    if lsof -Pi :${port} -sTCP:LISTEN -t >/dev/null 2>&1 ; then
        # 获取占用端口的进程PID
        local occupied_pid=$(lsof -Pi :${port} -sTCP:LISTEN -t)

        if [ -n "$occupied_pid" ]; then
            local proc_name=$(ps -p $occupied_pid -o comm= 2>/dev/null || echo "")

            # 检查是否为Docker相关进程
            if echo "$proc_name" | grep -qiE "docker|com\.docker|vpnkit|containerd"; then
                # 找到占用该端口的Docker容器并重启它
                local container_id=$(docker ps --filter "publish=${port}" --format '{{.ID}}' 2>/dev/null | head -1)
                if [ -n "$container_id" ]; then
                    local container_name=$(docker inspect --format '{{.Name}}' "$container_id" 2>/dev/null | sed 's/^\///')
                    echo -e "${YELLOW}  ⚠️  端口 ${port} 被Docker容器占用 (容器: $container_name)，正在重启容器...${NC}"
                    docker restart "$container_id" >/dev/null 2>&1
                    echo -e "${GREEN}  ✓ Docker容器 $container_name 已重启${NC}"
                else
                    echo -e "${YELLOW}  ⚠️  端口 ${port} 被Docker进程占用但未找到对应容器，跳过清理${NC}"
                    echo -e "${RED}  ❌ 请手动释放端口 ${port}${NC}"
                    return 1
                fi
            else
                # 非Docker进程，直接清理
                echo -e "${YELLOW}  ⚠️  端口 ${port} 已被占用，正在清理...${NC}"
                echo -e "${YELLOW}  正在停止占用端口的进程 (PID: $occupied_pid, 进程: $proc_name)...${NC}"

                kill $occupied_pid 2>/dev/null || true

                local count=0
                while ps -p $occupied_pid > /dev/null 2>&1 && [ $count -lt 5 ]; do
                    sleep 1
                    count=$((count + 1))
                done

                if ps -p $occupied_pid > /dev/null 2>&1; then
                    echo -e "${YELLOW}  强制停止进程...${NC}"
                    kill -9 $occupied_pid 2>/dev/null || true
                    sleep 1
                fi

                echo -e "${GREEN}  ✓ 端口 ${port} 已清理${NC}"
            fi
        fi
    fi
    
    # 启动服务
    cd "${service_path}"
    nohup $PYTHON_CMD "${service_file}" > "${SCRIPT_DIR}/${log_file}" 2>&1 &
    local pid=$!
    
    # 保存PID
    echo $pid > "${SCRIPT_DIR}/${pid_file}"
    
    # 等待服务启动
    sleep 2
    
    # 检查进程是否还在运行
    if ps -p $pid > /dev/null; then
        echo -e "${GREEN}  ✓ ${service_name} 启动成功 (PID: $pid)${NC}"
        echo -e "${BLUE}    日志: logs/${service_name}.log${NC}"
        echo -e "${BLUE}    访问: http://localhost:${port}${NC}"
    else
        echo -e "${RED}  ❌ ${service_name} 启动失败，请查看日志: logs/${service_name}.log${NC}"
        rm -f "${SCRIPT_DIR}/${pid_file}"
        return 1
    fi
    
    cd "${SCRIPT_DIR}"
    echo ""
}

# 1. 启动PDF提取服务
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

# 5. 启动 DeepSeek-OCR 服务（可选）
echo -e "${BLUE}----------------------------------------${NC}"
echo -e "${YELLOW}检查 DeepSeek-OCR 服务...${NC}"
DEEPSEEK_SCRIPT="Information-Extraction/deepseekocr/start_deepseek_ocr.sh"
DEEPSEEK_API="Information-Extraction/deepseekocr/api_server_mineru_format.py"

if [ -f "$DEEPSEEK_API" ]; then
    echo -e "${GREEN}✓ DeepSeek-OCR 服务可用${NC}"
    echo -e "${YELLOW}是否启动 DeepSeek-OCR 服务? [y/N]${NC}"
    
    # 如果环境变量 AUTO_START_DEEPSEEK=true，则自动启动
    if [ "$AUTO_START_DEEPSEEK" = "true" ]; then
        response="y"
        echo -e "${GREEN}自动启动模式 (AUTO_START_DEEPSEEK=true)${NC}"
    else
        # 设置5秒超时，默认不启动
        read -t 5 -r response || response="n"
    fi
    
    if [[ "$response" =~ ^[Yy]$ ]]; then
        echo -e "${YELLOW}启动 DeepSeek-OCR 服务...${NC}"
        echo -e "${BLUE}提示: DeepSeek-OCR 需要在后台独立运行${NC}"
        echo -e "${BLUE}请在新终端运行: bash $DEEPSEEK_SCRIPT${NC}"
        echo -e "${YELLOW}或设置 AUTO_START_DEEPSEEK=true 环境变量自动启动${NC}\n"
    else
        echo -e "${YELLOW}⚠️  跳过 DeepSeek-OCR 服务${NC}"
        echo -e "${BLUE}如需使用，请手动运行: bash $DEEPSEEK_SCRIPT${NC}\n"
    fi
else
    echo -e "${YELLOW}⚠️  DeepSeek-OCR 服务未安装（可选）${NC}\n"
fi

# 6. 启动 PaddleOCR-VL 服务（可选）
echo -e "${BLUE}----------------------------------------${NC}"
echo -e "${YELLOW}检查 PaddleOCR-VL 服务...${NC}"
PADDLEOCR_SCRIPT="Information-Extraction/paddleocr/start_paddleocr_vl.sh"
PADDLEOCR_API="Information-Extraction/paddleocr/api_paddleocr_vl_mineru.py"

if [ -f "$PADDLEOCR_API" ]; then
    echo -e "${GREEN}✓ PaddleOCR-VL 服务可用${NC}"
    echo -e "${YELLOW}是否启动 PaddleOCR-VL 服务? [y/N]${NC}"
    
    # 如果环境变量 AUTO_START_PADDLEOCR=true，则自动启动
    if [ "$AUTO_START_PADDLEOCR" = "true" ]; then
        response="y"
        echo -e "${GREEN}自动启动模式 (AUTO_START_PADDLEOCR=true)${NC}"
    else
        # 设置5秒超时，默认不启动
        read -t 5 -r response || response="n"
    fi
    
    if [[ "$response" =~ ^[Yy]$ ]]; then
        echo -e "${YELLOW}启动 PaddleOCR-VL 服务...${NC}"
        echo -e "${BLUE}提示: PaddleOCR-VL 需要在后台独立运行${NC}"
        echo -e "${BLUE}请在新终端运行: bash $PADDLEOCR_SCRIPT${NC}"
        echo -e "${YELLOW}或设置 AUTO_START_PADDLEOCR=true 环境变量自动启动${NC}\n"
    else
        echo -e "${YELLOW}⚠️  跳过 PaddleOCR-VL 服务${NC}"
        echo -e "${BLUE}如需使用，请手动运行: bash $PADDLEOCR_SCRIPT${NC}\n"
    fi
else
    echo -e "${YELLOW}⚠️  PaddleOCR-VL 服务未安装（可选）${NC}\n"
fi

echo -e "${BLUE}========================================${NC}"
echo -e "${GREEN}✅ 所有服务启动完成！${NC}"
echo -e "${BLUE}========================================${NC}\n"

echo -e "${YELLOW}服务列表:${NC}"
echo -e "  📄 PDF提取服务:     http://localhost:3510"
echo -e "  ✂️  文本切分服务:     http://localhost:3511"
echo -e "  🗄️  向量数据库服务:   http://localhost:3512"
echo -e "  💬 对话检索服务:     http://localhost:3513"
echo -e "  🤖 DeepSeek-OCR:    http://localhost:8705 ${YELLOW}(可选，需手动启动)${NC}"
echo -e "  🔍 PaddleOCR-VL:    http://localhost:8802 ${YELLOW}(可选，需手动启动)${NC}"

echo -e "\n${YELLOW}常用命令:${NC}"
echo -e "  查看服务状态: ${GREEN}./status_services.sh${NC}"
echo -e "  查看所有日志: ${GREEN}tail -f logs/*.log${NC}"
echo -e "  查看单个日志: ${GREEN}tail -f logs/chat.log${NC}"
echo -e "  停止所有服务: ${GREEN}./stop_all_services.sh${NC}"

echo -e "\n${BLUE}========================================${NC}\n"


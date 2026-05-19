import uuid
import json
import os
import requests
import time
import numpy as np
from typing import Dict, List, Any, Optional
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from pymilvus import connections, Collection, CollectionSchema, FieldSchema, DataType, utility
from dotenv import load_dotenv

# 加载 backend/.env 文件
env_path = Path(__file__).parent.parent.parent / '.env'
load_dotenv(dotenv_path=env_path, override=True)

# 环境变量配置
MILVUS_HOST = os.getenv("MILVUS_HOST")
MILVUS_PORT = os.getenv("MILVUS_PORT")
EMBEDDING_URL = os.getenv("EMBEDDING_URL")
EMBEDDING_MODEL_NAME = os.getenv("EMBEDDING_MODEL_NAME")
EMBEDDING_API_KEY = os.getenv("EMBEDDING_API_KEY")

# Pydantic 模型定义
class DocumentChunk(BaseModel):
    chunk_text: str
    filename: str
    file_id: Optional[str] = None
    embedding: Optional[List[float]] = None
    metadata: Dict[str, Any] = {}

class UploadKBRequest(BaseModel):
    collection_name: str
    file_data: Dict[str, Any]

class UploadResponse(BaseModel):
    filename: str
    file_id: str
    status: str
    message: str
    chunks_count: int = 0

class SearchRequest(BaseModel):
    collection_name: str
    query_text: str
    top_k: int = 10
    filter_expr: Optional[str] = None

class SearchByFilenameRequest(BaseModel):
    collection_name: str
    filename: str
    top_k: int = 10

class DeleteRequest(BaseModel):
    collection_name: str
    filename: str

class DeleteKBRequest(BaseModel):
    collection_name: str

class MilvusRAGService:
    def __init__(self):
        self.milvus_host = MILVUS_HOST
        self.milvus_port = MILVUS_PORT
        self.embedding_url = self._normalize_embedding_url(EMBEDDING_URL)
        self.embedding_model_name = EMBEDDING_MODEL_NAME
        self.embedding_api_key = EMBEDDING_API_KEY
        
        # 验证 API key
        if not self.embedding_api_key:
            print("⚠️  警告: EMBEDDING_API_KEY 未设置，请在 .env 文件中配置")
        elif len(self.embedding_api_key) < 10:
            print("⚠️  警告: EMBEDDING_API_KEY 看起来不正确（长度过短）")
        
        print(f"Milvus配置: {self.milvus_host}:{self.milvus_port}")
        print(f"Embedding配置: URL={self.embedding_url}, Model={self.embedding_model_name}")
        print(f"Embedding API Key: {'已配置' if self.embedding_api_key else '❌ 未配置'}")
        
        self.connect_to_milvus()
    
    def _normalize_embedding_url(self, url: Optional[str]) -> str:
        """
        规范化 embedding URL，确保包含 /embeddings 路径
        
        Args:
            url: 原始 URL
            
        Returns:
            规范化后的 URL
        """
        if not url:
            raise ValueError("EMBEDDING_URL 环境变量未设置，请在 .env 文件中配置")
        
        url = url.rstrip('/')
        
        # 如果是 DashScope 兼容模式，自动添加 /embeddings
        if 'dashscope' in url.lower() and 'compatible-mode' in url.lower():
            if not url.endswith('/embeddings'):
                url = url + '/embeddings'
                print(f"⚠️  自动修复 Embedding URL: {url}")
        # 如果是 OpenAI 兼容 API，确保有 /embeddings
        elif 'openai' in url.lower() or 'api' in url.lower():
            if not url.endswith('/embeddings'):
                # 如果以 /v1 结尾，替换为 /v1/embeddings
                if url.endswith('/v1'):
                    url = url + '/embeddings'
                elif not url.endswith('/embeddings'):
                    url = url.rstrip('/') + '/embeddings'
                print(f"⚠️  自动修复 Embedding URL: {url}")
        
        return url
    
    def connect_to_milvus(self):
        """连接到Milvus服务"""
        try:
            connections.connect(
                "default", 
                host=self.milvus_host, 
                port=self.milvus_port
            )
            print(f"Successfully connected to Milvus at {self.milvus_host}:{self.milvus_port}")
        except Exception as e:
            print(f"Failed to connect to Milvus: {e}")
            raise
    
    def generate_embedding(self, text: str) -> List[float]:
        """单个文本生成向量（用于query）"""
        try:
            headers = {
                "Content-Type": "application/json",
                "Authorization": f"Bearer {self.embedding_api_key}"
            }
            
            payload = {
                "model": self.embedding_model_name,
                "input": [text]
            }
            
            response = requests.post(self.embedding_url, json=payload, headers=headers, timeout=30)
            
            if response.status_code == 200:
                result = response.json()
                embedding = result["data"][0]["embedding"]
                return embedding
            else:
                error_detail = response.text[:200] if response.text else "无详细信息"
                error_msg = (
                    f"❌ Embedding API 调用失败: HTTP {response.status_code}\n"
                    f"   URL: {self.embedding_url}\n"
                    f"   错误详情: {error_detail}\n"
                    f"   请检查:\n"
                    f"   1. EMBEDDING_URL 是否正确（应包含 /embeddings 路径）\n"
                    f"   2. EMBEDDING_API_KEY 是否有效\n"
                    f"   3. 网络连接是否正常"
                )
                print(error_msg)
                raise HTTPException(
                    status_code=500,
                    detail=f"Embedding API 调用失败: {response.status_code}. 请检查配置和网络连接。"
                )
                
        except HTTPException:
            raise
        except Exception as e:
            error_msg = (
                f"❌ Embedding 生成异常: {str(e)}\n"
                f"   URL: {self.embedding_url}\n"
                f"   请检查配置和网络连接"
            )
            print(error_msg)
            raise HTTPException(
                status_code=500,
                detail=f"Embedding 生成失败: {str(e)}"
            )
    
    def generate_embeddings_batch(self, texts: List[str], batch_size: int = 10) -> List[List[float]]:
        """
        批量生成embeddings，使用线程池并行处理多个批次
        
        Args:
            texts: 文本列表
            batch_size: 每批次处理的文本数量
        
        Returns:
            按顺序返回的embedding列表
        """
        if not texts:
            return []
        
        total_texts = len(texts)
        print(f"开始批量生成 {total_texts} 个文本的embeddings，批次大小: {batch_size}")
        
        # 预分配结果列表
        all_embeddings = [None] * total_texts
        start_time = time.time()
        
        def process_batch(batch_idx: int, batch_texts: List[str]) -> tuple:
            """处理单个批次"""
            start_idx = batch_idx * batch_size
            
            try:
                headers = {
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self.embedding_api_key}"
                }
                
                payload = {
                    "model": self.embedding_model_name,
                    "input": batch_texts
                }
                
                response = requests.post(
                    self.embedding_url, 
                    json=payload, 
                    headers=headers, 
                    timeout=60
                )
                
                if response.status_code == 200:
                    result = response.json()
                    batch_embeddings = [item["embedding"] for item in result["data"]]
                    return batch_idx, start_idx, batch_embeddings, None
                else:
                    error_detail = response.text[:200] if response.text else "无详细信息"
                    
                    # 解析错误信息
                    error_json = {}
                    try:
                        error_json = response.json() if response.text else {}
                    except:
                        pass
                    
                    error_message = error_json.get("error", {}).get("message", error_detail)
                    error_code = error_json.get("error", {}).get("code", "")
                    
                    # 针对 401 错误提供更详细的提示
                    if response.status_code == 401:
                        error_msg = (
                            f"❌ 批次 {batch_idx + 1} Embedding API 认证失败: HTTP 401\n"
                            f"   URL: {self.embedding_url}\n"
                            f"   错误: {error_message}\n"
                            f"   错误代码: {error_code}\n"
                            f"   \n"
                            f"   🔧 解决方案:\n"
                            f"   1. 检查 .env 文件中的 EMBEDDING_API_KEY 是否正确\n"
                            f"   2. 确认 API key 是否有效且未过期\n"
                            f"   3. 如果是 DashScope，请访问 https://dashscope.console.aliyun.com/ 获取新的 API key\n"
                            f"   4. 确保 API key 格式正确（通常以 'sk-' 开头）"
                        )
                    else:
                        error_msg = (
                            f"❌ 批次 {batch_idx + 1} Embedding API 调用失败: HTTP {response.status_code}\n"
                            f"   URL: {self.embedding_url}\n"
                            f"   错误详情: {error_message}"
                        )
                    
                    print(error_msg)
                    # 不再使用随机向量，而是抛出异常
                    raise Exception(
                        f"批次 {batch_idx + 1} Embedding API 调用失败: {response.status_code}. "
                        f"{error_message}"
                    )
                    
            except Exception as e:
                error_msg = f"❌ 批次 {batch_idx + 1} 处理异常: {str(e)}"
                print(error_msg)
                # 不再使用随机向量，而是重新抛出异常
                raise Exception(f"批次 {batch_idx + 1} Embedding 生成失败: {str(e)}")
        
        # 准备批次
        batches = []
        for i in range(0, total_texts, batch_size):
            batch_end = min(i + batch_size, total_texts)
            batches.append((i // batch_size, texts[i:batch_end]))
        
        # 使用线程池并行处理
        errors = []
        with ThreadPoolExecutor(max_workers=4) as executor:
            future_to_batch = {
                executor.submit(process_batch, batch_idx, batch_texts): batch_idx
                for batch_idx, batch_texts in batches
            }
            
            for future in as_completed(future_to_batch):
                try:
                    batch_idx, start_idx, batch_embeddings, error = future.result()
                    
                    # 填充结果
                    for i, embedding in enumerate(batch_embeddings):
                        all_embeddings[start_idx + i] = embedding
                except Exception as e:
                    errors.append(str(e))
        
        # 如果有错误，抛出异常
        if errors:
            error_summary = "\n".join(errors[:3])  # 只显示前3个错误
            if len(errors) > 3:
                error_summary += f"\n... 还有 {len(errors) - 3} 个批次失败"
            
            # 检查是否是 401 认证错误
            is_auth_error = any("401" in err or "认证失败" in err or "invalid_api_key" in err.lower() for err in errors)
            
            if is_auth_error:
                error_detail = (
                    f"❌ Embedding API 认证失败（HTTP 401）\n\n"
                    f"🔧 解决方案:\n"
                    f"1. 检查项目根目录或 backend 目录下的 .env 文件\n"
                    f"2. 确认 EMBEDDING_API_KEY 配置正确\n"
                    f"3. 如果是 DashScope（阿里云），请访问:\n"
                    f"   https://dashscope.console.aliyun.com/\n"
                    f"   获取新的 API key\n"
                    f"4. API key 格式通常为: sk-xxxxxxxxxxxxx\n\n"
                    f"📝 配置示例（.env 文件）:\n"
                    f"   EMBEDDING_URL=https://dashscope.aliyuncs.com/compatible-mode/v1\n"
                    f"   EMBEDDING_MODEL_NAME=text-embedding-v4\n"
                    f"   EMBEDDING_API_KEY=sk-your-api-key-here\n\n"
                    f"错误详情:\n{error_summary}"
                )
            else:
                error_detail = (
                    f"批量生成 Embedding 失败，共 {len(errors)} 个批次出错。\n"
                    f"请检查:\n"
                    f"1. EMBEDDING_URL 是否正确（应包含 /embeddings 路径）\n"
                    f"2. EMBEDDING_API_KEY 是否有效\n"
                    f"3. 网络连接是否正常\n\n"
                    f"错误详情:\n{error_summary}"
                )
            
            raise HTTPException(
                status_code=500,
                detail=error_detail
            )
        
        elapsed = time.time() - start_time
        rate = total_texts / elapsed if elapsed > 0 else 0
        print(f"批量生成完成，总耗时: {elapsed:.2f}秒，平均速率: {rate:.2f} 文本/秒")
        
        return all_embeddings
    
    def get_model_dimension(self, model_name: str) -> int:
        """获取模型的向量维度"""
        model_dimensions = {
            "jina-embeddings-v4": 2048,
            "jina-embeddings-v3": 1024,
            "jina-embeddings-v2-base-zh": 512,
            "text-embedding-ada-002": 1536,
            "text-embedding-v4": 1024
        }
        return model_dimensions.get(model_name, 1024)
    
    def create_collection_schema(self, embedding_dim: int = 1024) -> CollectionSchema:
        """创建Collection的Schema"""
        fields = [
            FieldSchema(name="id", dtype=DataType.INT64, is_primary=True, auto_id=True),
            FieldSchema(name="chunk_text", dtype=DataType.VARCHAR, max_length=65535),
            FieldSchema(name="filename", dtype=DataType.VARCHAR, max_length=255),
            FieldSchema(name="file_id", dtype=DataType.VARCHAR, max_length=100),
            FieldSchema(name="embedding", dtype=DataType.FLOAT_VECTOR, dim=embedding_dim),
            FieldSchema(name="metadata", dtype=DataType.VARCHAR, max_length=65535),
            FieldSchema(name="created_at", dtype=DataType.VARCHAR, max_length=50)
        ]
        
        schema = CollectionSchema(
            fields=fields,
            description="RAG Knowledge Base Collection"
        )
        return schema
    
    def generate_collection_id(self) -> str:
        """生成符合Milvus规范的collection ID"""
        import time
        timestamp = int(time.time() * 1000)  # 毫秒级时间戳
        return f"kb_{timestamp}"

    def save_name_mapping(self, collection_id: str, display_name: str):
        """保存collection ID和显示名称的映射关系到JSON文件"""
        import json
        from pathlib import Path

        # 映射文件路径
        mapping_file = Path(__file__).parent / "collection_name_mapping.json"

        # 读取现有映射
        mappings = {}
        if mapping_file.exists():
            with open(mapping_file, 'r', encoding='utf-8') as f:
                mappings = json.load(f)

        # 更新映射
        mappings[collection_id] = {
            "display_name": display_name,
            "created_at": datetime.now().isoformat()
        }

        # 保存映射
        with open(mapping_file, 'w', encoding='utf-8') as f:
            json.dump(mappings, f, ensure_ascii=False, indent=2)

        print(f"Saved mapping: {collection_id} -> {display_name}")

    def get_name_mapping(self, collection_id: str = None) -> Dict[str, Any]:
        """获取名称映射"""
        import json
        from pathlib import Path

        mapping_file = Path(__file__).parent / "collection_name_mapping.json"

        if not mapping_file.exists():
            return {}

        with open(mapping_file, 'r', encoding='utf-8') as f:
            mappings = json.load(f)

        if collection_id:
            return mappings.get(collection_id, {})
        return mappings

    def delete_name_mapping(self, collection_id: str):
        """删除名称映射"""
        import json
        from pathlib import Path

        mapping_file = Path(__file__).parent / "collection_name_mapping.json"

        if not mapping_file.exists():
            return

        with open(mapping_file, 'r', encoding='utf-8') as f:
            mappings = json.load(f)

        if collection_id in mappings:
            del mappings[collection_id]

            with open(mapping_file, 'w', encoding='utf-8') as f:
                json.dump(mappings, f, ensure_ascii=False, indent=2)

            print(f"Deleted mapping: {collection_id}")

    def create_knowledge_base(self, display_name: str, embedding_dim: int = None) -> tuple:
        """
        创建知识库（Collection）

        Args:
            display_name: 用户输入的显示名称（可以是中文）
            embedding_dim: embedding维度

        Returns:
            (collection_id, success): 返回collection ID和是否成功
        """
        try:
            # 生成符合Milvus规范的collection ID
            collection_id = self.generate_collection_id()

            if utility.has_collection(collection_id):
                # 理论上不会发生，因为使用时间戳
                collection_id = self.generate_collection_id()

            if embedding_dim is None:
                embedding_dim = self.get_model_dimension(self.embedding_model_name)

            schema = self.create_collection_schema(embedding_dim)
            collection = Collection(name=collection_id, schema=schema)

            # 创建索引
            index_params = {
                "metric_type": "COSINE",
                "index_type": "IVF_FLAT",
                "params": {"nlist": 1024}
            }
            collection.create_index(field_name="embedding", index_params=index_params)

            # 参考milvus_kb_service: 创建后立即加载collection
            collection.load()

            # 保存名称映射
            self.save_name_mapping(collection_id, display_name)

            print(f"Created knowledge base: {collection_id} ('{display_name}') with embedding_dim: {embedding_dim}")
            return collection_id, True

        except Exception as e:
            print(f"Failed to create knowledge base: {e}")
            raise
    
    def delete_knowledge_base(self, collection_id: str) -> bool:
        """删除知识库"""
        try:
            if utility.has_collection(collection_id):
                utility.drop_collection(collection_id)
                # 同时删除名称映射
                self.delete_name_mapping(collection_id)
                print(f"Deleted knowledge base: {collection_id}")
                return True
            return False
        except Exception as e:
            print(f"Failed to delete knowledge base: {e}")
            raise
    
    def create_or_get_collection(self, collection_name: str, embedding_dim: int = None) -> Collection:
        """创建或获取Collection"""
        if utility.has_collection(collection_name):
            collection = Collection(collection_name)
            # 确保已加载
            try:
                collection.load()
            except Exception as e:
                print(f"加载已存在的collection时出错: {e}")
        else:
            if embedding_dim is None:
                embedding_dim = self.get_model_dimension(self.embedding_model_name)
                
            schema = self.create_collection_schema(embedding_dim)
            collection = Collection(name=collection_name, schema=schema)
            
            index_params = {
                "metric_type": "COSINE",
                "index_type": "IVF_FLAT",
                "params": {"nlist": 1024}
            }
            collection.create_index(field_name="embedding", index_params=index_params)
            
            # 参考milvus_kb_service: 创建后立即加载
            collection.load()
        
        return collection
    
    def parse_json_file(self, json_data: Dict[str, Any]) -> List[DocumentChunk]:
        """解析JSON文件并转换为DocumentChunk列表"""
        try:
            documents = []
            
            # 提取基本信息
            filename = json_data.get("filename", "unknown.txt")
            if filename.startswith("/"):
                filename = os.path.basename(filename)
            
            # 获取file_id（优先使用传入的file_id，否则生成新的）
            file_id = json_data.get("file_id", str(uuid.uuid4()))
            
            data_section = json_data.get("data", {})
            chunks = data_section.get("chunks", [])
                        
            # 为每个chunk创建DocumentChunk
            for i, chunk in enumerate(chunks):
                chunk_text = chunk.get("text", "")
                if not chunk_text.strip():
                    print(f"跳过空chunk {i}")
                    continue
                
                # 构建metadata
                metadata = {
                    "page_start": chunk.get("page_start", 1),
                    "page_end": chunk.get("page_end", 1),
                    "pages": chunk.get("pages", [1]),
                    "text_length": chunk.get("text_length", len(chunk_text)),
                    "continued": chunk.get("continued", False),
                    "cross_page_bridge": chunk.get("cross_page_bridge", False),
                    "is_table_like": chunk.get("is_table_like", False),
                    "chunk_index": i
                }
                
                # 添加文档级别的metadata
                if "metadata" in data_section:
                    metadata.update(data_section["metadata"])
                
                doc = DocumentChunk(
                    chunk_text=chunk_text,
                    filename=filename,
                    file_id=file_id,  # 使用统一的file_id
                    metadata=metadata
                )
                documents.append(doc)
            
            return documents
            
        except Exception as e:
            print(f"Failed to parse JSON file: {e}")
            raise HTTPException(status_code=400, detail=f"JSON解析失败: {str(e)}")
    
    def insert_documents(self, collection_name: str, documents: List[DocumentChunk]) -> List[str]:
        """
        批量插入文档到Collection
        参考milvus_kb_service.py的操作方式
        """
        if not documents:
            return []
        
        try:
            # 准备数据
            print(f"准备 {len(documents)} 个文档数据")
            
            chunk_texts = []
            filenames = []
            file_ids = []
            metadatas = []
            
            for doc in documents:
                chunk_texts.append(doc.chunk_text)
                filenames.append(doc.filename)
                file_ids.append(doc.file_id or str(uuid.uuid4()))
                metadatas.append(json.dumps(doc.metadata, ensure_ascii=False))
            
            # 批量生成embeddings（DashScope API 限制批次大小不超过 10）
            print(f"批量生成embeddings")
            EMBED_BATCH_SIZE = 10
            embeddings = self.generate_embeddings_batch(chunk_texts, batch_size=EMBED_BATCH_SIZE)
            
            # 检测embedding维度
            embedding_dim = len(embeddings[0])
            print(f"检测到embedding维度: {embedding_dim}")
            
            # 创建或获取collection（会自动load）
            collection = self.create_or_get_collection(collection_name, embedding_dim)
            
            # 分批插入Milvus
            print(f"分批插入Milvus")
            MILVUS_BATCH_SIZE = 1000
            total_docs = len(documents)
            
            current_time = datetime.now().isoformat()
            
            for i in range(0, total_docs, MILVUS_BATCH_SIZE):
                end_idx = min(i + MILVUS_BATCH_SIZE, total_docs)
                
                # 准备当前批次数据 - 参考milvus_kb_service.py的entities格式
                entities = [
                    chunk_texts[i:end_idx],
                    filenames[i:end_idx],
                    file_ids[i:end_idx],
                    embeddings[i:end_idx],
                    metadatas[i:end_idx],
                    [current_time] * (end_idx - i)
                ]
                
                # 插入 - 参考milvus_kb_service.py，不调用flush
                collection.insert(entities)
            
            print(f"插入完成，共 {len(file_ids)} 条文档")
            
            # 插入完成后，确保collection保持加载状态（虽然理论上已经加载）
            try:
                if not collection.has_index():
                    collection.load()
                    print("插入后重新加载collection")
            except Exception as load_err:
                print(f"插入后加载collection警告: {load_err}")
            
            return file_ids
            
        except Exception as e:
            print(f"插入文档失败: {e}")
            raise HTTPException(status_code=500, detail=f"插入文档失败: {str(e)}")
    
    def search_by_text(self, collection_name: str, query_text: str, 
                      top_k: int = 10, filter_expr: Optional[str] = None) -> List[Dict]:
        """根据文本搜索相似文档"""
        try:
            if not utility.has_collection(collection_name):
                raise HTTPException(status_code=404, detail=f"知识库 {collection_name} 不存在")
            
            # 生成查询向量
            print(f"为查询文本生成embedding: {query_text[:50]}...")
            query_embedding = self.generate_embedding(query_text)
            
            collection = Collection(collection_name)
            
            # 参考milvus_kb_service: 确保collection已加载
            try:
                # 检查collection是否有索引（间接判断是否需要load）
                if not collection.has_index():
                    print(f"Collection '{collection_name}' 没有索引，正在加载...")
                    collection.load()
                else:
                    # 即使有索引，也尝试load以确保在内存中
                    collection.load()
                print(f"Collection '{collection_name}' 已确保加载")
            except Exception as load_err:
                print(f"加载collection时出错: {load_err}")
                # 尝试继续，可能已经加载
            
            search_params = {
                "metric_type": "COSINE",
                "params": {"nprobe": 10}
            }
            
            output_fields = ["chunk_text", "filename", "file_id", "metadata", "created_at"]
            
            print(f"执行向量搜索，top_k: {top_k}")
            results = collection.search(
                data=[query_embedding],
                anns_field="embedding",
                param=search_params,
                limit=top_k,
                expr=filter_expr,
                output_fields=output_fields
            )
            
            # 格式化结果
            formatted_results = []
            for hits in results:
                for hit in hits:
                    result = {
                        "id": hit.id,
                        "score": hit.score,
                        "chunk_text": hit.entity.get("chunk_text"),
                        "filename": hit.entity.get("filename"),
                        "file_id": hit.entity.get("file_id"),
                        "metadata": json.loads(hit.entity.get("metadata", "{}")),
                        "created_at": hit.entity.get("created_at")
                    }
                    formatted_results.append(result)
            
            print(f"搜索完成，找到 {len(formatted_results)} 个结果")
            return formatted_results
            
        except Exception as e:
            print(f"搜索失败: {e}")
            import traceback
            print(f"详细错误: {traceback.format_exc()}")
            raise HTTPException(status_code=500, detail=f"搜索失败: {str(e)}")
    
    def search_by_filename(self, collection_name: str, filename: str, top_k: int = 10) -> List[Dict]:
        """根据文件名检索知识库内信息"""
        try:
            if not utility.has_collection(collection_name):
                raise HTTPException(status_code=404, detail=f"知识库 {collection_name} 不存在")
            
            collection = Collection(collection_name)
            
            # 确保collection已加载
            try:
                collection.load()
                print(f"Collection '{collection_name}' 已加载")
            except Exception as load_err:
                print(f"加载collection警告: {load_err}")
            
            # 构建查询表达式
            expr = f'filename == "{filename}"'
            print(f"根据文件名查询: {expr}")
            
            # 执行查询
            results = collection.query(
                expr=expr,
                limit=top_k,
                output_fields=["chunk_text", "filename", "file_id", "metadata", "created_at"]
            )
            
            # 格式化结果
            formatted_results = []
            for result in results:
                formatted_result = {
                    "id": result.get("id"),
                    "chunk_text": result.get("chunk_text"),
                    "filename": result.get("filename"),
                    "file_id": result.get("file_id"),
                    "metadata": json.loads(result.get("metadata", "{}")),
                    "created_at": result.get("created_at")
                }
                formatted_results.append(formatted_result)
            
            print(f"根据文件名 {filename} 找到 {len(formatted_results)} 个结果")
            return formatted_results
            
        except Exception as e:
            print(f"根据文件名检索失败: {e}")
            import traceback
            print(f"详细错误: {traceback.format_exc()}")
            raise HTTPException(status_code=500, detail=f"根据文件名检索失败: {str(e)}")
    
    def delete_documents_by_filename(self, collection_name: str, filename: str) -> int:
        """根据文件名删除文档"""
        try:
            if not utility.has_collection(collection_name):
                raise HTTPException(status_code=404, detail=f"知识库 {collection_name} 不存在")
            
            collection = Collection(collection_name)
            
            # 删除前确保collection已加载
            try:
                collection.load()
            except Exception as load_err:
                print(f"加载collection警告: {load_err}")
            
            # 删除前先查询要删除的文档数量
            expr = f'filename == "{filename}"'
            try:
                # 查询匹配的文档数量
                results = collection.query(
                    expr=expr,
                    output_fields=["id"],
                    limit=16384
                )
                deleted_count = len(results)
                print(f"准备删除文件 {filename}，共 {deleted_count} 个chunks")
            except Exception as query_err:
                print(f"查询删除数量失败: {query_err}")
                deleted_count = 0
            
            # 执行删除
            print(f"执行删除操作: {expr}")
            delete_result = collection.delete(expr)
            
            # 立即刷新，确保删除操作生效
            try:
                collection.flush()
                print(f"删除操作已刷新到磁盘")
            except Exception as flush_err:
                print(f"刷新删除操作警告: {flush_err}")
            
            # 获取实际删除的数量
            if hasattr(delete_result, 'delete_count') and delete_result.delete_count is not None:
                actual_deleted = delete_result.delete_count
            else:
                actual_deleted = deleted_count
            
            print(f"删除文件 {filename} 成功，实际删除 {actual_deleted} 个chunks")
            return actual_deleted if actual_deleted > 0 else deleted_count
            
        except Exception as e:
            print(f"删除失败: {e}")
            raise HTTPException(status_code=500, detail=f"删除失败: {str(e)}")
    
    def list_knowledge_bases(self) -> List[Dict[str, Any]]:
        """列出所有知识库，包含display_name"""
        try:
            collection_ids = utility.list_collections()
            mappings = self.get_name_mapping()  # 获取所有映射

            result = []
            for collection_id in collection_ids:
                mapping = mappings.get(collection_id, {})
                result.append({
                    "collection_id": collection_id,
                    "display_name": mapping.get("display_name", collection_id),
                    "created_at": mapping.get("created_at", "")
                })

            return result
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"获取知识库列表失败: {str(e)}")

    def get_collection_stats(self, collection_id: str, force_refresh: bool = False) -> Dict[str, Any]:
        """
        获取知识库统计信息（优化版本）
        
        Args:
            collection_id: 知识库ID
            force_refresh: 是否强制刷新（默认False，仅在删除操作后需要）
        """
        try:
            if not utility.has_collection(collection_id):
                raise HTTPException(status_code=404, detail=f"知识库 {collection_id} 不存在")

            collection = Collection(collection_id)

            # 确保collection已加载（只在需要时加载）
            try:
                # 检查是否已加载，避免重复加载
                collection.load()
            except Exception as load_err:
                # 如果已经加载，会抛出异常，可以忽略
                pass

            # 只在强制刷新时才执行 flush（删除操作后需要）
            if force_refresh:
                try:
                    collection.flush()
                except Exception as flush_err:
                    pass

            # 获取实体总数（chunk数）- 这是轻量级操作
            total_chunks = collection.num_entities

            # 获取显示名称（从缓存文件读取，非常快）
            mapping = self.get_name_mapping(collection_id)
            display_name = mapping.get("display_name", collection_id)

            # 优化：使用采样查询而不是查询所有记录
            # 只查询前 1000 条记录来估算文档数量
            total_documents = 0
            latest_update = None
            
            try:
                # 快速查询：只获取 filename 字段，限制数量
                results = collection.query(
                    expr="id > 0",
                    output_fields=["filename", "created_at"],
                    limit=2000  # 减少查询量，提高速度
                )

                if results:
                    # 统计唯一文件名
                    unique_filenames = set()
                    for result in results:
                        filename = result.get("filename")
                        if filename:
                            unique_filenames.add(filename)
                        
                        # 获取最新更新时间
                        created_at = result.get("created_at")
                        if created_at:
                            if latest_update is None or created_at > latest_update:
                                latest_update = created_at
                    
                    total_documents = len(unique_filenames)

            except Exception as query_err:
                # 查询失败时，使用估算值
                print(f"查询统计信息失败: {query_err}")
                total_documents = 1 if total_chunks > 0 else 0

            return {
                "collection_id": collection_id,
                "collection_name": display_name,
                "total_documents": total_documents,
                "total_chunks": total_chunks,
                "last_updated": latest_update
            }

        except Exception as e:
            print(f"获取统计信息失败: {e}")
            raise HTTPException(status_code=500, detail=f"获取统计信息失败: {str(e)}")

    def get_collection_documents(self, collection_id: str) -> List[Dict[str, Any]]:
        """获取知识库中的文档列表（按文件名去重，支持 V1 和 V2）"""
        try:
            if not utility.has_collection(collection_id):
                raise HTTPException(status_code=404, detail=f"知识库 {collection_id} 不存在")

            collection = Collection(collection_id)

            # 确保collection已加载
            try:
                collection.load()
            except Exception as load_err:
                print(f"加载collection警告: {load_err}")

            # 查询所有记录
            try:
                results = collection.query(
                    expr="id > 0",
                    output_fields=["filename", "file_id", "metadata", "created_at"],
                    limit=16384
                )

                print(f"\n📊 查询知识库文档列表: {collection_id}")
                print(f"  - 总记录数: {len(results)}")

                # 按文件名分组统计
                doc_stats = {}
                for idx, result in enumerate(results):
                    filename = result.get("filename")
                    if not filename:
                        continue

                    if filename not in doc_stats:
                        # 解析metadata获取额外信息
                        metadata_str = result.get("metadata", "{}")
                        try:
                            metadata = json.loads(metadata_str)
                        except:
                            metadata = {}

                        # ✅ 关键：从 metadata 中提取文件系统的 file_id
                        # V1: metadata.file_id (如 file_20251016_d398cfa1)
                        # V2: metadata.file_id (UUID 格式，如 bdde5a1e-b522-4de5-9948-2e1d721a7292)
                        # 如果 metadata 中没有，则使用 Milvus 的 file_id
                        actual_file_id = metadata.get("file_id", result.get("file_id"))
                        
                        # 打印前3个文档的 ID 信息
                        if idx < 3:
                            print(f"\n  文档 {idx+1}: {filename}")
                            print(f"    - Milvus file_id: {result.get('file_id')}")
                            print(f"    - Metadata file_id: {metadata.get('file_id')}")
                            print(f"    - 实际使用 file_id: {actual_file_id}")
                            print(f"    - API version: {metadata.get('api_version', 'v1')}")

                        doc_stats[filename] = {
                            "filename": filename,
                            "file_id": actual_file_id,  # ✅ 使用 metadata 中的 file_id
                            "chunks": 0,
                            "created_at": result.get("created_at"),
                            "metadata": metadata,
                            "api_version": metadata.get("api_version", "v1")  # ✅ 添加版本信息
                        }

                    doc_stats[filename]["chunks"] += 1

                # 转换为列表并排序（按创建时间倒序）
                documents = list(doc_stats.values())
                documents.sort(key=lambda x: x.get("created_at", ""), reverse=True)

                print(f"\n  ✓ 去重后文档数: {len(documents)}\n")

                return documents

            except Exception as query_err:
                print(f"查询文档列表失败: {query_err}")
                return []

        except Exception as e:
            print(f"获取文档列表失败: {e}")
            raise HTTPException(status_code=500, detail=f"获取文档列表失败: {str(e)}")

    def get_all_stats(self, quick_mode: bool = True) -> Dict[str, Any]:
        """
        获取所有知识库的汇总统计信息（优化版本）
        
        Args:
            quick_mode: 快速模式（默认True），使用轻量级统计
        """
        try:
            collections = utility.list_collections()
            total_collections = len(collections)
            total_documents = 0
            total_chunks = 0
            collection_details = []
            
            # 预加载所有名称映射（一次性读取）
            all_mappings = self.get_name_mapping()

            for collection_name in collections:
                try:
                    if quick_mode:
                        # 快速模式：只获取基本统计，不查询详细文档
                        collection = Collection(collection_name)
                        try:
                            collection.load()
                        except:
                            pass
                        
                        chunks = collection.num_entities
                        mapping = all_mappings.get(collection_name, {})
                        display_name = mapping.get("display_name", collection_name)
                        
                        # 快速模式：文档数设为 0，需要点击详情页才能看到实际数量
                        stats = {
                            "collection_id": collection_name,
                            "collection_name": display_name,
                            "total_documents": 0,  # 快速模式不计算文档数，显示为 0
                            "total_chunks": chunks,
                            "last_updated": None
                        }
                    else:
                        # 详细模式：获取完整统计
                        stats = self.get_collection_stats(collection_name)
                    
                    total_chunks += stats["total_chunks"]
                    if stats["total_documents"] > 0:
                        total_documents += stats["total_documents"]
                    collection_details.append(stats)
                    
                except Exception as e:
                    print(f"获取 {collection_name} 统计信息失败: {e}")
                    continue

            return {
                "total_collections": total_collections,
                "total_documents": total_documents,
                "total_chunks": total_chunks,
                "collections": collection_details
            }

        except Exception as e:
            print(f"获取汇总统计失败: {e}")
            raise HTTPException(status_code=500, detail=f"获取汇总统计失败: {str(e)}")

# FastAPI 应用
app = FastAPI(title="Milvus RAG Service", version="2.0.0")

# 配置CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # 允许所有来源，生产环境应该限制具体域名
    allow_credentials=True,
    allow_methods=["*"],  # 允许所有HTTP方法
    allow_headers=["*"],  # 允许所有headers
)

# 初始化Milvus服务
milvus_service = MilvusRAGService()

@app.post("/knowledge_base/create")
async def create_knowledge_base(display_name: str):
    """创建知识库"""
    try:
        # 检查是否已存在同名知识库
        existing_kbs = milvus_service.list_knowledge_bases()
        for kb in existing_kbs:
            if kb.get("display_name", "").lower() == display_name.lower():
                return {
                    "status": "error",
                    "message": f"知识库名称 '{display_name}' 已存在，请使用其他名称"
                }
        
        collection_id, success = milvus_service.create_knowledge_base(display_name)

        if success:
            return {
                "status": "success",
                "message": f"知识库 '{display_name}' 创建成功",
                "collection_id": collection_id,
                "display_name": display_name
            }
        else:
            return {
                "status": "error",
                "message": f"知识库创建失败"
            }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

class DeleteKBByIdRequest(BaseModel):
    collection_id: str

@app.delete("/knowledge_base/delete")
async def delete_knowledge_base(request: DeleteKBByIdRequest):
    """删除知识库"""
    try:
        success = milvus_service.delete_knowledge_base(request.collection_id)
        if success:
            return {"status": "success", "message": f"知识库删除成功"}
        else:
            return {"status": "not_found", "message": f"知识库不存在"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/knowledge_base/list")
async def list_knowledge_bases():
    """列出所有知识库"""
    try:
        kbs = milvus_service.list_knowledge_bases()
        return {"status": "success", "knowledge_bases": kbs}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

class RenameKBRequest(BaseModel):
    collection_id: str
    new_display_name: str

@app.post("/knowledge_base/rename")
async def rename_knowledge_base(request: RenameKBRequest):
    """重命名知识库"""
    try:
        # 检查新名称是否已存在
        existing_kbs = milvus_service.list_knowledge_bases()
        for kb in existing_kbs:
            if kb.get("collection_id") != request.collection_id and \
               kb.get("display_name", "").lower() == request.new_display_name.lower():
                return {
                    "status": "error",
                    "message": f"知识库名称 '{request.new_display_name}' 已存在，请使用其他名称"
                }
        
        # 检查知识库是否存在
        collection_ids = utility.list_collections()
        if request.collection_id not in collection_ids:
            return {
                "status": "error",
                "message": f"知识库 '{request.collection_id}' 不存在"
            }
        
        # 更新显示名称（保留原有的 created_at）
        existing_mapping = milvus_service.get_name_mapping(request.collection_id)
        created_at = existing_mapping.get("created_at", datetime.now().isoformat())
        
        # 使用更新的 save_name_mapping，但需要保留 created_at
        import json
        from pathlib import Path
        mapping_file = Path(__file__).parent / "collection_name_mapping.json"
        mappings = {}
        if mapping_file.exists():
            with open(mapping_file, 'r', encoding='utf-8') as f:
                mappings = json.load(f)
        
        # 更新映射，保留 created_at
        mappings[request.collection_id] = {
            "display_name": request.new_display_name,
            "created_at": created_at  # 保留原有创建时间
        }
        
        # 保存映射
        with open(mapping_file, 'w', encoding='utf-8') as f:
            json.dump(mappings, f, ensure_ascii=False, indent=2)
        
        print(f"Renamed knowledge base: {request.collection_id} -> '{request.new_display_name}'")
        
        return {
            "status": "success",
            "message": f"知识库已重命名为 '{request.new_display_name}'",
            "collection_id": request.collection_id,
            "display_name": request.new_display_name
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/upload_json", response_model=UploadResponse)
async def upload_json_file(request: UploadKBRequest):
    """上传JSON文件到知识库（V1 格式）"""
    try:
        # 解析JSON文件
        documents = milvus_service.parse_json_file(request.file_data)
        
        if not documents:
            raise HTTPException(status_code=400, detail="未找到有效的文档chunks")
        
        # 插入文档
        file_ids = milvus_service.insert_documents(request.collection_name, documents)
        
        # 获取文件名
        filename = request.file_data.get("filename", "unknown.txt")
        if filename.startswith("/"):
            filename = os.path.basename(filename)
        
        response = UploadResponse(
            filename=filename,
            file_id=documents[0].file_id if documents else str(uuid.uuid4()),
            status="success",
            message=f"文件上传成功（V1），处理了{len(documents)}个chunks",
            chunks_count=len(documents)
        )
        
        return response
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/upload_json/v2")
async def upload_json_file_v2(request: Dict[str, Any]):
    """
    上传 output.json 格式的数据到知识库（OCR 2.0）
    
    请求格式：
    {
      "collection_name": "kb_123",
      "file_id": "原始file_id",  // 必须，用于前端查找文件
      "output_json": {
        "backend": "pipeline",
        "version": "2.5.4",
        "results": {
          "文件名": {
            "md_content": "...",
            "chunks": [...],
            "images": {...},
            "page_images": [...]
          }
        }
      },
      "result_key": "文件名"  // 可选
    }
    
    返回：存储结果
    """
    try:
        
        # 提取请求参数
        collection_name = request.get("collection_name")
        file_id_original = request.get("file_id")  # 原始 file_id
        output_json = request.get("output_json", {})
        result_key = request.get("result_key")
        
        if not collection_name:
            raise HTTPException(status_code=400, detail="缺少 collection_name 参数")
        
        if not file_id_original:
            raise HTTPException(status_code=400, detail="缺少 file_id 参数")
        
        print(f"📋 请求参数:")
        print(f"  - Collection: {collection_name}")
        print(f"  - File ID: {file_id_original}")
        print(f"  - Result Key: {result_key or '(自动)'}")
        
        # 提取 results
        results = output_json.get("results", {})
        if not results:
            print(f"❌ output_json 结构:")
            print(f"  - Keys: {list(output_json.keys())}")
            raise HTTPException(status_code=400, detail="output_json 中未找到 results 字段")
        
        # 获取 result_key
        if not result_key or result_key not in results:
            result_key = list(results.keys())[0]
            print(f"ℹ️  使用第一个键作为 result_key: {result_key}")
        
        result_data = results[result_key]
        
        print(f"\n📦 输入数据信息:")
        print(f"  - Backend: {output_json.get('backend', 'N/A')}")
        print(f"  - Version: {output_json.get('version', 'N/A')}")
        print(f"  - Result Key: {result_key}")
        print(f"  - 包含字段: {list(result_data.keys())}")
        print(f"  - 是否有 md_content: {'md_content' in result_data}")
        print(f"  - 是否有 chunks: {'chunks' in result_data}")
        print(f"  - 是否有 images: {'images' in result_data}")
        print(f"  - 是否有 page_images: {'page_images' in result_data}")
        
        if 'md_content' in result_data:
            print(f"  - md_content 长度: {len(result_data['md_content'])} 字符")
        
        # 提取 chunks
        chunks = result_data.get("chunks", [])
        if not chunks:
            print(f"❌ 未找到 chunks 或 chunks 为空")
            raise HTTPException(status_code=400, detail="未找到 chunks 字段或 chunks 为空")
        
        print(f"  - 总 chunks: {len(chunks)}")
        
        # 打印前3个 chunks 的结构
        print(f"\n📝 前 3 个 chunks 结构:")
        for i, chunk in enumerate(chunks[:3]):
            print(f"  Chunk {i+1}:")
            print(f"    - Keys: {list(chunk.keys())}")
            print(f"    - 页码: {chunk.get('page_start')}-{chunk.get('page_end')}")
            print(f"    - 文本长度: {chunk.get('text_length')}")
            print(f"    - 文本预览: {chunk.get('text', '')[:50]}...")
        
        # 构建 DocumentChunk 列表
        print(f"\n🔄 开始构建 DocumentChunk 列表...")
        documents = []
        filename = result_key + ".pdf"  # 恢复文件名
        
        for i, chunk in enumerate(chunks):
            chunk_text = chunk.get("text", "")
            if not chunk_text.strip():
                print(f"  ⚠️  跳过空 chunk {i}")
                continue
            
            # 构建 metadata（包含 V2 的额外字段 + 原始 file_id）
            metadata = {
                "file_id": file_id_original,  # 保存原始 file_id
                "page_start": chunk.get("page_start", 1),
                "page_end": chunk.get("page_end", 1),
                "pages": chunk.get("pages", [1]),
                "text_length": chunk.get("text_length", len(chunk_text)),
                "continued": chunk.get("continued", False),
                "cross_page_bridge": chunk.get("cross_page_bridge", False),
                "is_table_like": chunk.get("is_table_like", False),
                "chunk_index": i,
                "headers": chunk.get("headers", {}),  # V2 特有
                "extraction_method": output_json.get("backend", "unknown"),  # V2 特有
                "version": output_json.get("version", "unknown"),  # V2 特有
                "api_version": "v2"  # 标记为 V2 数据
            }
            
            doc = DocumentChunk(
                chunk_text=chunk_text,
                filename=filename,
                file_id=file_id_original,  # ✅ 使用原始 file_id
                metadata=metadata
            )
            documents.append(doc)
        
        print(f"  ✓ 构建完成，有效 chunks: {len(documents)}")
        
        # 插入到 Milvus
        print(f"\n🗄️  开始插入到 Milvus（Collection: {collection_name}）...")
        file_ids = milvus_service.insert_documents(collection_name, documents)
        
        print("\n" + "="*80)
        print("✅ OCR 2.0 数据存储完成")
        print("="*80)
        print(f"📊 存储统计:")
        print(f"  - Collection: {collection_name}")
        print(f"  - 文件名: {filename}")
        print(f"  - 插入数量: {len(file_ids)}")
        print(f"  - Backend: {output_json.get('backend')}")
        print(f"  - Version: {output_json.get('version')}")
        print("="*80 + "\n")
        
        return {
            "status": "success",
            "message": f"OCR 2.0 数据上传成功，处理了 {len(documents)} 个 chunks",
            "collection_name": collection_name,
            "filename": filename,
            "chunks_count": len(documents),
            "backend": output_json.get("backend"),
            "version": output_json.get("version")
        }
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"\n" + "="*80)
        print(f"❌ OCR 2.0 数据存储失败")
        print("="*80)
        print(f"错误: {e}")
        import traceback
        traceback.print_exc()
        print("="*80 + "\n")
        raise HTTPException(status_code=500, detail=f"OCR 2.0 数据存储失败: {str(e)}")

@app.post("/search")
async def search_documents(request: SearchRequest):
    """根据问题搜索相似文档"""
    try:
        results = milvus_service.search_by_text(
            collection_name=request.collection_name,
            query_text=request.query_text,
            top_k=request.top_k,
            filter_expr=request.filter_expr
        )
        
        return {
            "status": "success",
            "query": request.query_text,
            "results": results,
            "total": len(results)
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.post("/search_by_filename")
async def search_by_filename(request: SearchByFilenameRequest):
    """根据文件名检索知识库内信息"""
    try:
        results = milvus_service.search_by_filename(
            collection_name=request.collection_name,
            filename=request.filename,
            top_k=request.top_k
        )
        
        return {
            "status": "success",
            "filename": request.filename,
            "results": results,
            "total": len(results)
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/delete")
async def delete_documents(request: DeleteRequest):
    """删除文档"""
    try:
        deleted_count = milvus_service.delete_documents_by_filename(
            collection_name=request.collection_name,
            filename=request.filename
        )
        
        return {
            "status": "success",
            "message": f"已删除文件 {request.filename}",
            "deleted_count": deleted_count
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/health")
async def health_check():
    """健康检查"""
    return {"status": "healthy", "service": "Milvus RAG Service"}

@app.get("/stats/collection/{collection_name}")
async def get_collection_stats(collection_name: str):
    """获取单个知识库的统计信息"""
    try:
        stats = milvus_service.get_collection_stats(collection_name)
        return {"status": "success", "data": stats}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/stats/all")
async def get_all_stats(quick: bool = True):
    """
    获取所有知识库的汇总统计信息
    
    Args:
        quick: 快速模式（默认True），只获取基本统计，加载更快
               设置为 False 获取详细统计（包含文档数量）
    """
    try:
        stats = milvus_service.get_all_stats(quick_mode=quick)
        return {"status": "success", "data": stats}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/knowledge_base/{collection_id}/documents")
async def get_knowledge_base_documents(collection_id: str):
    """获取知识库中的文档列表"""
    try:
        documents = milvus_service.get_collection_documents(collection_id)
        stats = milvus_service.get_collection_stats(collection_id)

        return {
            "status": "success",
            "collection_id": collection_id,
            "collection_name": stats["collection_name"],
            "total_documents": stats["total_documents"],
            "total_chunks": stats["total_chunks"],
            "last_updated": stats["last_updated"],
            "documents": documents
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/document/{file_id}/details")
async def get_document_details(file_id: str):
    """获取文档的详细信息，包括PDF、Markdown、chunks等（支持 V1 和 V2）"""
    try:
        print("\n" + "="*80)
        print(f"📄 获取文档详情请求 - /document/{file_id}/details")
        print("="*80)
        print(f"  - File ID: {file_id}")
        
        # 定义基础路径（V1 和 V2 现在都使用同一个路径，从环境变量读取）
        import os
        upload_base = Path(os.getenv(
            "UPLOAD_BASE_DIR",
            "/home/MuyuWorkSpace/01_TrafficProject/Multimodal_RAG_OCR/backend/output/uploads"
        ))
        extraction_base = Path(os.getenv(
            "EXTRACTION_RESULTS_DIR",
            "/home/MuyuWorkSpace/01_TrafficProject/Multimodal_RAG_OCR/backend/output/extraction_results"
        ))
        
        base_dirs_v1 = {
            'upload': upload_base,
            'extraction': extraction_base
        }
        base_dirs_v2 = {
            'upload': upload_base,
            'extraction': extraction_base
        }
        
        # 查找文件目录
        print(f"\n🔍 查找文件...")
        
        extraction_dir = extraction_base / file_id
        base_upload_dir = upload_base
        
        if not extraction_dir.exists():
            print(f"  ❌ 目录不存在: {extraction_dir}")
            raise HTTPException(status_code=404, detail=f"文档 {file_id} 不存在")
        
        print(f"  ✓ 找到目录: {extraction_dir}")
        
        # 通过文件特征判断版本（V1 vs V2）
        # V2特征：有 *_extraction.md 或 *_chunked_output.json 文件
        # V1特征：有 chunks.json 和 *.md (不含_extraction后缀)
        has_v2_extraction = len(list(extraction_dir.glob("*_extraction.md"))) > 0
        has_v2_chunked = len(list(extraction_dir.glob("*_chunked_output.json"))) > 0
        has_v1_chunks = (extraction_dir / "chunks.json").exists()
        
        if has_v2_extraction or has_v2_chunked:
            api_version = "v2"
            print(f"  ✓ 识别为 V2 格式 (有 *_extraction.md 或 *_chunked_output.json)")
        elif has_v1_chunks:
            api_version = "v1"
            print(f"  ✓ 识别为 V1 格式 (有 chunks.json)")
        else:
            # 默认为V1（兼容老数据）
            api_version = "v1"
            print(f"  ⚠️  无法明确识别版本，默认使用 V1")
        
        print(f"  - 使用版本: {api_version}")
        
        # 读取metadata.json（V1 和 V2 通用）或者 V2 的 metadata 文件
        metadata_files = list(extraction_dir.glob("*_metadata.json")) + [extraction_dir / "metadata.json"]
        metadata_path = None
        for mf in metadata_files:
            if mf.exists():
                metadata_path = mf
                break
        
        if not metadata_path:
            print(f"  ❌ 未找到 metadata 文件")
            raise HTTPException(status_code=404, detail="元数据文件不存在")

        print(f"  ✓ 找到 metadata: {metadata_path.name}")
        
        with open(metadata_path, 'r', encoding='utf-8') as f:
            metadata = json.load(f)

        # 读取chunks（V1 和 V2 格式不同）
        print(f"\n📦 读取 chunks...")
        chunks_data = []
        
        if api_version == "v2":
            # V2: 从 chunked_output.json 中读取
            chunked_files = list(extraction_dir.glob("*_chunked_output.json"))
            if chunked_files:
                chunked_file = chunked_files[0]
                print(f"  - V2 格式: {chunked_file.name}")
                with open(chunked_file, 'r') as f:
                    chunked_json = json.load(f)
                    # 从 results 中提取 chunks
                    results = chunked_json.get('results', {})
                    if results:
                        result_key = list(results.keys())[0]
                        chunks_data = results[result_key].get('chunks', [])
                print(f"  ✓ 读取到 {len(chunks_data)} 个 chunks (V2)")
            else:
                print(f"  ⚠️  未找到 V2 chunked_output.json")
        else:
            # V1: 从 chunks.json 中读取
            chunks_path = extraction_dir / "chunks.json"
            if chunks_path.exists():
                print(f"  - V1 格式: chunks.json")
                with open(chunks_path, 'r') as f:
                    full_chunks = json.load(f)
                    if isinstance(full_chunks, dict) and 'chunks' in full_chunks:
                        chunks_data = full_chunks.get('chunks', [])
                    else:
                        chunks_data = full_chunks
                print(f"  ✓ 读取到 {len(chunks_data)} 个 chunks (V1)")

        # 读取markdown（V1 和 V2 格式不同）
        print(f"\n📝 读取 markdown...")
        markdown_content = ""
        
        if api_version == "v2":
            # V2: 从 *_extraction.md 读取
            md_files = list(extraction_dir.glob("*_extraction.md"))
            if md_files:
                md_file = md_files[0]
                print(f"  - V2 格式: {md_file.name}")
                with open(md_file, 'r', encoding='utf-8') as f:
                    markdown_content = f.read()
                print(f"  ✓ Markdown 长度: {len(markdown_content)} 字符 (V2)")
        else:
            # V1: 从文件名.md 读取
            markdown_path = extraction_dir / f"{metadata['filename'].replace('.pdf', '.md')}"
            if markdown_path.exists():
                print(f"  - V1 格式: {markdown_path.name}")
                with open(markdown_path, 'r', encoding='utf-8') as f:
                    markdown_content = f.read()
                print(f"  ✓ Markdown 长度: {len(markdown_content)} 字符 (V1)")

        # 查找PDF文件（V1 和 V2 路径不同）
        print(f"\n📎 查找 PDF 文件...")
        pdf_filename_pattern = f"*{file_id}*{metadata['filename']}"
        pdf_path = None
        
        # 递归查找
        for pdf_file in base_upload_dir.rglob("*.pdf"):
            if file_id in pdf_file.name and metadata['filename'] in pdf_file.name:
                pdf_path = pdf_file
                print(f"  ✓ 找到 PDF: {pdf_path}")
                break
        
        if not pdf_path:
            print(f"  ⚠️  未找到 PDF 文件")

        print(f"\n" + "="*80)
        print(f"✅ 文档详情提取完成 ({api_version.upper()})")
        print("="*80)
        print(f"  - Filename: {metadata.get('filename')}")
        print(f"  - Chunks: {len(chunks_data)}")
        print(f"  - Markdown: {len(markdown_content)} 字符")
        print(f"  - PDF: {'有' if pdf_path else '无'}")
        print("="*80 + "\n")

        return {
            "status": "success",
            "file_id": file_id,
            "filename": metadata.get('filename'),
            "api_version": api_version,  # ✅ 返回版本信息
            "metadata": metadata.get('metadata', {}) if api_version == "v1" else metadata,
            "extraction_time": metadata.get('extraction_time'),
            "extraction_mode": metadata.get('extraction_mode'),  # V2 特有
            "markdown": markdown_content,
            "chunks": chunks_data,
            "pdf_url": f"/document/{file_id}/pdf" if pdf_path else None,
            "total_chunks": len(chunks_data),
            "total_pages": metadata.get('total_pages', 0) if api_version == "v2" else metadata.get('metadata', {}).get('total_pages', 0),
            "total_images": metadata.get('total_images', 0) if api_version == "v2" else metadata.get('metadata', {}).get('total_images', 0)
        }
    except HTTPException:
        raise
    except Exception as e:
        print(f"获取文档详情失败: {e}")
        raise HTTPException(status_code=500, detail=f"获取文档详情失败: {str(e)}")

@app.get("/document/{file_id}/pdf")
async def get_document_pdf(file_id: str):
    """直接返回PDF文件，Content-Disposition设置为inline以便浏览器内嵌显示（支持 V1 和 V2）"""
    try:
        print(f"\n📎 获取 PDF 文件请求: {file_id}")
        
        # 定义基础路径（V1 和 V2 现在都使用同一个路径，从环境变量读取）
        import os
        upload_base = Path(os.getenv(
            "UPLOAD_BASE_DIR",
            "/home/MuyuWorkSpace/01_TrafficProject/Multimodal_RAG_OCR/backend/output/uploads"
        ))
        extraction_base = Path(os.getenv(
            "EXTRACTION_RESULTS_DIR",
            "/home/MuyuWorkSpace/01_TrafficProject/Multimodal_RAG_OCR/backend/output/extraction_results"
        ))
        
        base_dirs_v1 = {
            'upload': upload_base,
            'extraction': extraction_base
        }
        base_dirs_v2 = {
            'upload': upload_base,
            'extraction': extraction_base
        }
        
        # 查找文件目录
        extraction_dir = extraction_base / file_id
        base_upload_dir = upload_base
        
        if not extraction_dir.exists():
            raise HTTPException(status_code=404, detail="文档不存在")
        
        # 通过文件特征判断版本（V1 vs V2）
        has_v2_extraction = len(list(extraction_dir.glob("*_extraction.md"))) > 0
        has_v2_chunked = len(list(extraction_dir.glob("*_chunked_output.json"))) > 0
        has_v1_chunks = (extraction_dir / "chunks.json").exists()
        
        if has_v2_extraction or has_v2_chunked:
            api_version = "v2"
        elif has_v1_chunks:
            api_version = "v1"
        else:
            api_version = "v1"  # 默认V1
        
        print(f"  - 使用版本: {api_version}")
        
        # 读取metadata
        metadata_files = list(extraction_dir.glob("*_metadata.json")) + [extraction_dir / "metadata.json"]
        metadata_path = None
        for mf in metadata_files:
            if mf.exists():
                metadata_path = mf
                break
        
        if not metadata_path:
            raise HTTPException(status_code=404, detail="metadata文件不存在")

        with open(metadata_path, 'r', encoding='utf-8') as f:
            metadata = json.load(f)

        # 查找PDF文件
        filename = metadata.get('filename', '')
        pdf_path = None
        
        # 递归查找
        for pdf_file in base_upload_dir.rglob("*.pdf"):
            if file_id in pdf_file.name and filename in pdf_file.name:
                pdf_path = pdf_file
                break

        if not pdf_path or not pdf_path.exists():
            print(f"  ❌ PDF 文件未找到")
            raise HTTPException(status_code=404, detail="PDF文件不存在")

        print(f"  ✓ 找到 PDF: {pdf_path}")

        # 返回PDF，设置为inline模式以便浏览器内嵌显示
        from fastapi.responses import Response
        from urllib.parse import quote
        with open(pdf_path, 'rb') as f:
            pdf_content = f.read()

        # URL encode the filename for proper handling of Chinese characters
        encoded_filename = quote(filename)

        print(f"  ✓ 返回 PDF ({api_version.upper()}): {filename}\n")

        return Response(
            content=pdf_content,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f"inline; filename*=UTF-8''{encoded_filename}",
                "Cache-Control": "public, max-age=3600"
            }
        )
    except HTTPException:
        raise
    except Exception as e:
        print(f"获取PDF文件失败: {e}")
        raise HTTPException(status_code=500, detail=f"获取PDF文件失败: {str(e)}")

@app.get("/document/{file_id}/images/{image_name:path}")
async def get_document_image(file_id: str, image_name: str):
    """获取文档提取的图片"""
    try:
        from urllib.parse import unquote
        
        # 使用环境变量获取基础路径
        base_extraction_dir = Path(os.getenv(
            "EXTRACTION_RESULTS_DIR",
            str(Path(__file__).parent.parent.parent / "output" / "extraction_results")
        ))
        
        # URL 解码图片名（处理中文字符）
        decoded_image_name = unquote(image_name)

        # 图片路径
        image_path = base_extraction_dir / file_id / "images" / decoded_image_name

        if not image_path.exists():
            print(f"❌ 图片不存在: {image_path}")
            raise HTTPException(status_code=404, detail=f"图片不存在: {decoded_image_name}")

        # 根据文件扩展名设置media_type
        ext = image_path.suffix.lower()
        media_types = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.gif': 'image/gif',
            '.webp': 'image/webp'
        }
        media_type = media_types.get(ext, 'image/png')

        return FileResponse(
            path=str(image_path),
            media_type=media_type,
            headers={"Cache-Control": "public, max-age=3600"}
        )
    except HTTPException:
        raise
    except Exception as e:
        print(f"获取图片失败: {e}")
        raise HTTPException(status_code=500, detail=f"获取图片失败: {str(e)}")

if __name__ == "__main__":
    host = os.getenv("SERVER_HOST", "0.0.0.0")
    port = int(os.getenv("SERVER_PORT", "3512"))
    
    print("\n" + "="*60)
    print("Starting Milvus RAG Service")
    print("="*60)
    print(f"Server: http://{host}:{port}")
    print(f"Docs: http://{host}:{port}/docs")
    print("="*60 + "\n")
    
    uvicorn.run(app, host=host, port=port)
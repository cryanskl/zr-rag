# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

JY-RAG-3500 is a multimodal Retrieval-Augmented Generation (RAG) system built on VLM + OCR. It provides document parsing, intelligent text chunking, vector storage, and AI-powered dialogue capabilities.

## Architecture

The system runs 4 microservices behind a React frontend:

```
Frontend (3500) → PDF Extraction (3510) → Text Chunker (3511) → Milvus API (3512) ← Chat Service (3513)
                                                                      ↓
                                                              Milvus (19530) + MySQL (3306)
```

| Service | Port | Entry Point |
|---------|------|-------------|
| Frontend | 3500 | `frontend/` (Vite dev server) |
| PDF Extraction | 3510 | `backend/Information-Extraction/unified/unified_pdf_extraction_service.py` |
| Text Chunker | 3511 | `backend/Text_segmentation/markdown_chunker_api.py` |
| Milvus API | 3512 | `backend/Database/milvus_server/milvus_api.py` |
| Chat Service | 3513 | `backend/chat/kb_chat.py` |

## Common Commands

### Frontend (React/Vite/TypeScript)

```bash
cd frontend
npm install          # Install dependencies
npm run dev          # Start dev server on port 3500
npm run build        # TypeScript check + production build
npm run lint         # ESLint with zero warnings tolerance
npm run preview      # Preview production build
```

### Backend (Python/FastAPI)

```bash
cd backend
python -m venv venv && source venv/bin/activate
pip install -r requirements.txt

# Service management scripts
./start_all_services.sh     # Start all 4 backend services
./stop_all_services.sh      # Stop all services
./status_services.sh        # Check service status
./test_services.sh          # Health check all services

# Run individual service
python Information-Extraction/unified/unified_pdf_extraction_service.py
python Text_segmentation/markdown_chunker_api.py
python Database/milvus_server/milvus_api.py
python chat/kb_chat.py
```

### Docker

```bash
docker compose build        # Build all images
docker compose up -d        # Start all services
docker compose ps           # List running services
docker compose logs -f      # View live logs
docker compose down         # Stop services
docker compose down -v      # Stop and remove volumes (destructive)
```

## Environment Configuration

Backend services require `.env` in `backend/` with:
- `API_KEY`, `MODEL_NAME`, `MODEL_URL` - LLM API (Qwen VLM via DashScope)
- `EMBEDDING_URL`, `EMBEDDING_MODEL_NAME`, `EMBEDDING_API_KEY` - Embedding API
- `MILVUS_HOST`, `MILVUS_PORT` - Vector database connection

Frontend uses `frontend/.env` with `VITE_*` prefixed URLs for each service.

## Design System

The frontend uses an academic beige/brown color scheme (see `docs/Guidelines.md`):

- **Primary text**: `#2d2418` (deep brown-black)
- **Accent/emphasis**: `#a67c52` (tan brown)
- **Secondary accent**: `#8b7355` (deep tan)
- **Secondary text**: `#5c4a3a` (brown-gray)

Use serif fonts for Markdown headings. AI message backgrounds are pure white (`#ffffff`).

## Tech Stack

**Frontend**: React 18, Vite, TypeScript, TailwindCSS, Radix UI, React Hook Form + Zod

**Backend**: Python 3.9+, FastAPI, LangChain, PyMilvus

**Infrastructure**: Milvus (vectors), MySQL (metadata), Docker Compose, Nginx

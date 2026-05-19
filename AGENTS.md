# Repository Guidelines

## Project Structure & Module Organization

JY-RAG-3500 is a multimodal RAG system with a React/Vite frontend and Python backend services. Frontend code lives in `frontend/`, with components in `frontend/components/`, API/config helpers in `frontend/src/`, and styling/config beside `vite.config.ts` and `tailwind.config.ts`. Backend services live under `backend/`: OCR/PDF extraction in `Information-Extraction/`, chunking in `Text_segmentation/`, Milvus APIs in `Database/milvus_server/`, chat logic in `chat/`, plus FastAPI projects in `fastapi-document-retrieval/` and `knowledge-base-api/`. Documentation is in `docs/`.

## Build, Test, and Development Commands

- `docker compose build && docker compose up -d`: build and start the full stack.
- `docker compose ps` / `docker compose logs -f`: inspect health and logs.
- `cd frontend && npm install`: install frontend dependencies.
- `cd frontend && npm run dev`: run Vite on port `3500`.
- `cd frontend && npm run build`: type-check and build production assets.
- `cd frontend && npm run lint`: run ESLint with zero-warning enforcement.
- `cd backend && python -m venv venv && source venv/bin/activate && pip install -r requirements.txt`: install backend dependencies.
- `cd backend && ./start_all_services.sh`: start backend services on ports `3510`-`3513`.
- `cd backend && ./test_services.sh`: run service health checks.

## Coding Style & Naming Conventions

Use TypeScript for frontend changes and keep React components in `PascalCase` files, for example `KnowledgeBaseDetail.tsx`. Prefer hooks and typed props over implicit `any`. Python modules use `snake_case.py`; API code should follow existing FastAPI/Pydantic patterns. Keep configuration in `.env` files or Compose environment blocks, not hardcoded service logic.

## Testing Guidelines

Backend tests are service-local, for example `backend/fastapi-document-retrieval/tests/test_search.py`, `backend/Database/milvus_server/test_milvus_api.py`, and `backend/chat/test_kb_chat_api.py`. Name new tests `test_*.py` and place them near the service they verify. Run targeted tests from the relevant service directory with `pytest`, then use `./test_services.sh` for integration health checks. No frontend test runner is configured; use `npm run build` and `npm run lint`.

## Commit & Pull Request Guidelines

This checkout does not include `.git`, so no local history is available to infer conventions. Use imperative subjects such as `fix: handle empty search results` or `docs: update deployment notes`. Pull requests should describe the affected service or UI area, list validation commands, mention required environment variables, and include screenshots for visible frontend changes.

## Security & Configuration Tips

Copy `.env.production` or service templates before editing local secrets. Required keys include `API_KEY`, `EMBEDDING_API_KEY`, model names, and service URLs. Do not commit `.env`, OCR output, uploads, logs, Milvus/MySQL data volumes, or private documents from `backend/data/`.

![LineRef banner](banner.png)

# LineRef - Codebase Intelligence

LineRef is a codebase intelligence workspace for grounded Q&A over source repositories. It combines structure-aware chunking, hybrid lexical retrieval (BM25-style + symbol boost), optional vector fusion, and line-level citations.

This repo is split into a **React/Vite frontend** and a **Java 21 / Spring Boot 3 backend**.

## Architecture

| Layer | Technology | Responsibility |
|---|---|---|
| Frontend | React + Vite + TypeScript | Workspace UI, code search, pipeline lab, source inspector, graph views |
| API & orchestration | Spring Boot 3 (Java 21) | REST API, retrieval fusion/MMR, ask orchestration, indexing status (SSE), security config |
| Parsing & indexing | Spring `@Async` + chunking service | Structure-aware chunking, SHA-256 incremental diffing, async ingestion pipeline |
| Storage & search | H2 (dev) / PostgreSQL + pgvector (prod profile) | Repositories, files, chunks, embeddings, QA history; hybrid lexical/vector search |

> Production roadmap (scaffolded): Tree-sitter AST parsing, pgvector HNSW cosine search, Spring Security JWT/GitHub OAuth, Bucket4j rate limiting, Redis semantic cache, OSV/security scanning, and RAG evaluation (Recall@K/MRR/NDCG + faithfulness).

## Project layout

```text
.
├── src/                    # React frontend
├── server/                 # Legacy Node prototype (reference)
├── server.ts               # Legacy Node entry (reference)
├── backend/                # Spring Boot backend (primary)
│   ├── pom.xml
│   └── src/main/java/com/lineref/
│       ├── api/            # REST controllers + error handling
│       ├── config/         # Security, async executor
│       ├── domain/         # JPA entities
│       ├── dto/            # API DTOs
│       ├── repo/           # Spring Data repositories
│       ├── service/        # Chunking, indexing, retrieval, QA
│       └── util/           # Hashing/tokenization helpers
├── docker-compose.yml      # Postgres (pgvector) + Redis
└── vite.config.ts          # /api proxy to Spring backend
```

## Run locally

### 1) Start the Spring Boot backend

Prereqs: JDK 21+ and Maven.

```bash
cd backend
mvn spring-boot:run
```

The backend starts on `http://localhost:8080` with an embedded H2 database (`./.data/lineref`).

### 2) Start the frontend

```bash
npm install
npm run dev
```

Vite serves the UI on `http://localhost:3000` and proxies `/api/*` to `http://localhost:8080`.

## Configuration

Backend environment variables (see `backend/src/main/resources/application.yml`):

- `GEMINI_API_KEY` — optional. Enables Gemini answer synthesis. Without it, LineRef returns grounded extractive answers with citations.
- `GEMINI_MODEL` — synthesis model (default `gemini-2.5-flash`).
- `GEMINI_EMBEDDING_MODEL` — embedding model name (default `text-embedding-004`).
- `LINEREF_JWT_SECRET` — JWT secret for auth hardening.

### Postgres + pgvector profile

```bash
docker compose up -d
cd backend
mvn spring-boot:run -Dspring-boot.run.profiles=postgres
```

## Key API endpoints

- `GET /api/config` — runtime config/capabilities
- `GET /api/repos` / `POST /api/repos/upload` / `POST /api/repos/github`
- `GET /api/repos/{id}` / `DELETE /api/repos/{id}`
- `POST /api/repos/{id}/reindex` — incremental re-index (SHA-256 diff)
- `GET /api/repos/{id}/index/status` — SSE indexing status stream
- `GET /api/repos/{id}/chunks` / `GET /api/repos/{id}/file?path=...`
- `POST /api/repos/{id}/search` — hybrid lexical search + MMR + diagnostics
- `POST /api/repos/{id}/retrieve` — retrieval pipeline comparison
- `POST /api/repos/{id}/ask` — grounded Q&A with citations
- `GET /api/repos/{id}/insights` / `graph` / `contributors` / `security`

## Notes

- The default dev profile uses H2 for zero-setup local runs; switch to the `postgres` profile for pgvector-backed persistence.
- Embedding computation and Gemini synthesis are pluggable. Without a Gemini key, retrieval and citation-grounded extractive answers still work.
- The legacy Node server (`server.ts`) is kept as a reference prototype; the Spring backend is the primary API.

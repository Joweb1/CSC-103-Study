# CSC 103 Study — Technical Architecture & Operations Guide

## 1. Architecture Overview
**CSC 103 Study** is a mobile-first Progressive Web Application (PWA) built with React 19, TypeScript, Tailwind CSS v4, Three.js, Express, WebSockets (`ws`), PostgreSQL (Cloud SQL + Drizzle ORM), and Firebase Authentication.

- **Frontend (`src/`)**: Vite SPA bundled with `vite-plugin-pwa` (Workbox caching + Web App Manifest + PNG icons) and `idb` (IndexedDB offline storage).
- **Backend (`server.ts`, `src/server/`)**: Unified Node.js + Express HTTP and WebSocket (`/ws`) server on port `3000`, serving REST APIs (`/api/*`), real-time room & Group CBT channels, and Vite dev middleware (or static `dist/` in production).
- **Pure Domain Engine (`src/engine/`)**: Server-authoritative turn rules (`gameRules.ts`), CBT grading & ranking (`cbtRules.ts`), and Jaccard/hash deduplication (`similarity.ts`) — unit-tested with `node:test`.

## 2. Database Schema (PostgreSQL / Drizzle ORM)
Defined in `src/db/schema.ts` across 17 normalized tables:
- **Accounts & Identity**: `users`, `guest_identities` (hashed tokens, private email, verified `claimed_by_user_id` transfer).
- **Curriculum & Knowledge**: `courses`, `lectures`, `topics`, `course_documents` (SHA-256 deduplicated, private storage path), `knowledge_chunks`, `questions`.
- **Multiplayer Game**: `game_rooms` (JSONB authoritative state + visibility + optional PIN hash), `game_participants` (unique `(room_id, email)` constraint).
- **CBT Exams**: `cbt_sessions` (`individual` | `group`, `results_released`), `cbt_submissions` (unique `(session_id, email)`, locked upon submit).
- **Progress, Awards & Operations**: `user_flashcard_progress`, `flashcard_collections`, `awards`, `ai_generation_logs`, `platform_settings`.

## 3. Environment Variables
Configured in `.env.example` (never exposed to client code):
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`: Cloud SQL PostgreSQL connection credentials.
- `GEMINI_API_KEY`: Primary AI provider key (Gemini Interactions API `gemini-4-hydrogen`).
- `OPENROUTER_API_KEY`, `GROQ_API_KEY` *(optional)*: Fallback AI providers configurable in Super-Admin Settings.
- `SUPER_ADMIN_EMAIL`: Single server-side email authorized to access `/api/admin/*` endpoints (verified via Firebase ID token + `email_verified`).

## 4. Multi-Provider AI & Document Processing
- **Primary**: `@google/genai` Interactions API (`gemini-4-hydrogen`) for structured question generation and multimodal PDF text/diagram extraction.
- **Fallbacks**: OpenRouter and Groq OpenAI-compatible endpoints if configured in server env vars; every request logs provider, model, operation, and outcome to `ai_generation_logs`.
- **PDF Ingestion (`src/server/documentService.ts`)**: Uploads stored in private `private_uploads/` directory (path-traversal guarded via `path.resolve`), deduplicated by SHA-256, extracted via `unpdf` + multimodal Gemini fallback for scanned pages/diagrams, flagged for review when tables/diagrams are detected, and converted into `knowledge_chunks`.

## 5. Multiplayer Game Rules (Server-Authoritative)
Implemented in `src/engine/gameRules.ts` and synchronized via `src/server/gameHub.ts`:
- **Per-Room Mutex & Idempotent `turnVersion`**: Eliminates race conditions and double-tap duplicate scoring.
- **Strict Private Answer Projection**: `projectStateForParticipant()` strips `privateAnswerText` and `privateExplanation` for every participant except `currentQuestionerKey`.
- **Scoring & Passing**:
  - `correct`: Responder earns `+1` point and becomes the next questioner; game advances to next question.
  - `wrong`: Turn passes to the next eligible active player (`attemptedKeysForCurrentQuestion` tracked). If every other active player gets it wrong, the active questioner earns `+1` questioner point and remains questioner for the next question.
- **Question Modes**:
  - `fixed` (`10`/`20`/`30`/`50`): Pre-draws from approved bank first, then pending/AI supplement, finishing cleanly at target count.
  - `generate_as_we_go`: Starts with 10 questions and triggers background batch-of-10 replenishment when `<= 4` remain.

## 6. PWA & Offline Behavior
- **Works Offline**: App shell, downloaded CSC 103 flashcard decks, personal collections, known/revision markers, offline Individual CBT exams, and local score/award history (stored in IndexedDB `csc103-study-offline-v1`).
- **Requires Online**: Live Multiplayer rooms, Group CBT leaderboards, Google Sign-In, cloud sync, AI card generation, and Admin PDF processing.
- **Non-Destructive Updates**: Service worker uses `registerType: 'prompt'` so users update explicitly without losing local IndexedDB data.

## 7. Deployment & Known Limitations
- **Build & Start**: `npm run build` compiles Vite + PWA service worker; `npm run start` launches `tsx server.ts` on port `3000`.
- **Starter Curriculum**: Until the Super-Admin uploads official CSC 103 lecturer PDFs, the database lazily seeds 6 structured CSC 103 starter lectures/topics and 60 verified exam questions.
- **Single-Instance WebSocket Hub**: Real-time room sockets and per-room mutexes live in-process; horizontal multi-replica scaling would add a Redis Pub/Sub adapter.

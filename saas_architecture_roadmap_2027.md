# Task Tracker SaaS: Architecture, Go-Live Readiness & 2027 Roadmap

> **Vision:** An API-first, database-foundation-strong, multi-tenant, RBAC-governed task management SaaS architected for AI workflows, autonomous Agents, and Model Context Protocol (MCP) integrations in 2027.

---

## 1. What We Have Built So Far (Foundation & Phase 1)

### Core Tech Stack
* **Backend:** Python, FastAPI, SQLAlchemy ORM, Pydantic v2 validation.
* **Database:** PostgreSQL (`taskdb`) with dialect-aware fallbacks for SQLite in unit testing.
* **Frontend:** React + Vite SPA with clean state management and `AbortController` race-condition guards.
* **Testing & CI:** `pytest` + `TestClient` (backend), `Vitest` + React Testing Library (frontend), automated via GitHub Actions (`.github/workflows/tests.yml`).

### Data Model & Relational Architecture
* **Hierarchical Projects & Tasks:** Self-referencing foreign keys (`parent_id` on `projects`, `parent_task_id` on `tasks`) with `ON DELETE CASCADE` for clean subtree deletion.
* **Phase 1 Custom Fields Engine (No `ALTER TABLE` per field):**
  * Metadata stored in `custom_fields` with immutable, system-generated `CF-<alphanumeric>` IDs (enforced via PostgreSQL `CHECK (id ~ '^CF-[A-Za-z0-9]{1,20}$')` and `after_create` DDL event).
  * Supported types: `text`, `number`, `currency` (with `en-IN` / ISO currency formatting), `percent`, `date`, and `checkbox`.
  * Project-scoped (`project_id`) or Global (`project_id IS NULL`).
  * Task values stored in GIN-indexed `JSONB` (`custom_fields`) with server-side type validation and partial merge updates on `PATCH`.
* **Field Definition Management:** Full CRUD including editing field name, scope, and currency configuration via `PATCH /custom-fields/{id}` and inline editing in the grid.

### Dynamic View Builder & Virtual Tables
* **Read-Through SQL Views:** Dual-mode modal supporting both a **UI Builder** and raw **SQL Query** creation (`POST /views/builder`, `POST /views/sql`).
* **Custom Field Projections & Filtering:** Automatically translates `CF-` IDs into type-cast PostgreSQL `JSONB` expressions (e.g., `NULLIF(custom_fields->>'CF-...', '')::numeric`).
* **Column-to-Column Comparisons:** Filter rules support `value_type: "literal" | "column"`, allowing expressions like `Approved Budget < Budget` directly in the UI Builder.

### Reliability & Test Coverage
* **Race-Condition Guard:** Prevented unfiltered `/tasks` fetches before `activeProjectId` resolves using `AbortController` in `App.jsx`.
* **Defensive UI Rendering:** Normalized API array responses to prevent runtime crashes.
* **Idempotent Test Suites:** `conftest.py` fixture overrides with `StaticPool` for SQLite isolation, `db_dialect` guards for PostgreSQL-specific tests, and `try/finally` cleanup to prevent leftover state.

---

## 2. Pre-Go-Live Checklist (Hardening for Production SaaS)

Before opening this application to external customers, address these critical architectural, security, and operational gaps:

### A. Replace DDL `CREATE VIEW` with Metadata `saved_views`
* **Problem:** Letting users run `CREATE VIEW` in the `public` schema causes global name collisions across tenants, locks `tasks` against `ALTER TABLE` migrations, and requires elevated DDL database permissions.
* **Solution:** Store view definitions in a `saved_views` table (`id`, `tenant_id`, `project_id`, `name`, `columns` JSONB, `filters` JSONB, `order_by`, `order_dir`). Compile parameterized `SELECT` queries dynamically in `GET /views/{id}/data`. Restrict raw SQL views to internal admin tools only.

### B. Multi-Tenancy & Data Isolation
* Add a top-level `workspaces` (or `organizations`) table and attach `tenant_id` (UUID) to `projects`, `tasks`, `custom_fields`, and `saved_views`.
* **Defense in Depth:** Enforce `tenant_id` in FastAPI dependencies **and** enable PostgreSQL **Row-Level Security (RLS)** so a missed `WHERE` clause in application code can never leak cross-tenant data.

### C. Authentication, Authorization & RBAC
* Implement JWT / OAuth2 (or managed auth like Clerk/Auth0/Supabase Auth) with short-lived access tokens and refresh rotation.
* Introduce RBAC tables: `users`, `roles` (`Owner`, `Admin`, `Editor`, `Viewer`), `workspace_members`, and granular permissions (e.g., `custom_field:write`, `task:delete`, `view:create`).
* Support **API Keys / Service Accounts** with scoped permissions for programmatic and Agent/MCP access.

### D. Database Migrations & Indexing
* Replace `Base.metadata.create_all()` with **Alembic** migrations for versioned, zero-downtime schema changes.
* Add composite indexes aligned to tenant access patterns: `(tenant_id, project_id)`, `(tenant_id, updated_at DESC)`, and keep GIN indexes on `JSONB` `custom_fields`.
* Use connection pooling (e.g., **PgBouncer**) in front of PostgreSQL.

### E. API Security, Observability & DevOps
* **Rate Limiting & Pagination:** Add cursor-based pagination to `/tasks` and `/projects`, plus rate limiting per tenant/API key.
* **Audit Logging:** Track `created_by`, `updated_by`, and an immutable `audit_logs` table (essential for enterprise RBAC and knowing when an AI Agent modified a task vs. a human).
* **CI/CD Database Parity:** Add a PostgreSQL `services:` container to `.github/workflows/tests.yml` so CI runs all `JSONB`, regex `CHECK`, and RLS tests against real PostgreSQL.

---

## 3. Future Product Roadmap (Toward 2027)

### Phase 2: Rich Custom Fields (Select & Multi-Select)
* Add `select` and `multi_select` types with option definitions (`opt_<id>`, `label`, `color`) stored in `custom_fields.config`.
* Store immutable option IDs in task `JSONB` so renaming a label or changing a pill color instantly updates every task and view without data migration.

### Phase 3: Formula Engine & Rollups
* Introduce a sandboxed expression engine (e.g., `Approved Budget - Budget`, `% Complete`) evaluated safely without `eval()`.
* Add parent-task and project-level rollups (SUM, AVG, MIN, MAX, % completed of sub-tasks).

### Phase 4: Multi-Tenant Platform & Enterprise RBAC
* Workspace isolation with PostgreSQL RLS.
* Full RBAC + custom field-level permissions (e.g., restricting who can edit `Approved Budget`).
* Outbound webhooks and event log (`task.created`, `field.updated`) to power automation and AI triggers.

### Phase 5: AI, Autonomous Agents & MCP Readiness (2027)
Because the backend is **API-first**, uses **immutable `CF-` IDs**, and has a **strongly typed metadata layer**, it is naturally positioned for AI agents:
* **Self-Describing Schema API:** Expose a `GET /meta/schema` endpoint that returns projects, base columns, custom field definitions (`CF-` IDs, names, types, options), and valid operators—giving LLMs exact, hallucination-free context.
* **MCP Server Wrapper:** Build a lightweight Model Context Protocol (MCP) server on top of the REST API exposing structured tools:
  * `list_tasks(project_id, filters)`
  * `create_task(title, project_id, custom_fields)`
  * `update_task_field(task_id, field_id, value)`
  * `query_saved_view(view_id)`
* **Human-in-the-Loop Governance:** Leverage RBAC + Audit Logs so Agents operate under scoped service-account roles (e.g., can draft tasks or flag budget overruns, but cannot delete projects or approve budgets without human sign-off).
* **Hybrid Search (pgvector):** Add the `pgvector` extension directly inside PostgreSQL for semantic search over task titles, comments, and descriptions alongside exact `JSONB` SQL filtering.
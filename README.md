# NexaOS (`tusk-crud-app`)

An API-first, work-management application built with **FastAPI**, **React + Vite**, and **Neon PostgreSQL** (`ap-southeast-1`), designed to run seamlessly across **macOS** and **Windows** using a single shared cloud database.

---

## Prerequisites

* **Git**
* **Python 3.12+** (tested on 3.12–3.14)
* **Node.js 18+** & **npm**
* Access to the shared **Neon PostgreSQL** `DATABASE_URL` (pooled endpoint `-pooler` with `?sslmode=require`)

---

## Environment Configuration (`.env`)

Both macOS and Windows connect to the hosted **Neon PostgreSQL** database in Singapore (`ap-southeast-1`).

Create a `.env` file in the repository root (and/or inside `backend/.env` if running backend scripts directly) using your Neon **pooled** connection string:

```env
DATABASE_URL=postgresql+psycopg://<USER>:<PASSWORD>@ep-square-field-brnq8sbf-pooler.c-6.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
```

> **Security note:** Never commit `.env` to GitHub. Keep it in `.gitignore`.
>
> **Fallback warning:** If `DATABASE_URL` is not set, `backend/database.py` falls back to a default local PostgreSQL URL.

---

## Windows Setup (PowerShell)

Open PowerShell inside your project folder (e.g., `D:\FS\PostgreSQL`).

### First-Time Setup

```powershell
# 1. Backend virtual environment
Set-Location backend
python -m venv .crud-env
.\.crud-env\Scripts\Activate.ps1
pip install -r requirements.txt
pip install "psycopg[binary]" python-dotenv

# 2. Frontend dependencies
Set-Location ..\frontend
npm install
Set-Location ..
```

### Quickest Way to Run

```powershell
.\run-local.ps1
```

This loads `.env` (including the hosted Neon `DATABASE_URL`), then opens the FastAPI backend (`:8000`) and React/Vite frontend (`:5173`) in two separate PowerShell windows.

### Manual Commands (Two Terminals)

**Terminal 1 — Backend** (from `D:\FS\PostgreSQL`):
```powershell
. .\setup-env.ps1                 # dot-source to load DATABASE_URL from .env
Set-Location backend
& .\.crud-env\Scripts\python.exe -m uvicorn main:app --reload
```
*(Or use `python -m uvicorn main:app --reload` if the venv is activated via `.\backend\.crud-env\Scripts\Activate.ps1`.)*

**Terminal 2 — Frontend**:
```powershell
Set-Location frontend
npm install      # only needed the first time; node_modules is already present
npm run dev
```

*(Optional offline fallback: if you ever want to run a local PostgreSQL instance instead of Neon, use `.\start-postgres.ps1` and `.\stop-postgres.ps1`.)*

---

## macOS Setup (zsh)

Open a terminal inside the repository root (`tusk-crud-app`).

### First-Time Setup

```bash
# 1. Backend virtual environment
cd backend
python3 -m venv .crud-env
source .crud-env/bin/activate
pip install -r requirements.txt
pip install "psycopg[binary]" python-dotenv

# 2. Frontend dependencies
cd ../frontend
npm install
cd ..
```

### Running Locally (Two Terminals)

**Terminal 1 — Backend**:
```bash
cd backend
source .crud-env/bin/activate
uvicorn main:app --reload
```

**Terminal 2 — Frontend**:
```bash
cd frontend
npm run dev
```

---

## Local URLs

| Service | URL |
|---|---|
| FastAPI Backend | `http://127.0.0.1:8000` |
| Swagger API Docs | `http://127.0.0.1:8000/docs` |
| React / Vite App | `http://localhost:5173` |

---

## Running Tests

### Backend (`pytest`)

**macOS:**
```bash
cd backend
source .crud-env/bin/activate
pytest
```

**Windows (PowerShell):**
```powershell
Set-Location backend
& .\.crud-env\Scripts\python.exe -m pytest
```

### Frontend (`vitest`)

**macOS / Windows:**
```bash
cd frontend
npm test
```

---

## Troubleshooting

* **`Operation timed out` on port `5432`:** Some corporate Wi-Fi networks or VPNs block outbound PostgreSQL traffic on port `5432`. Disconnect from VPN, test on a mobile hotspot, or run one-off SQL migrations in the **Neon Console → SQL Editor**.
* **`invalid command \restrict` when importing a dump in Neon SQL Editor:** Strip `psql` meta-commands (`\restrict` / `\unrestrict`) and export data with `--column-inserts`:
  ```bash
  pg_dump -U <local_user> -d taskdb --data-only --column-inserts --no-owner --no-acl | grep -vE '^\\(un)?restrict ' > taskdb_data.sql
  ```
* **`ModuleNotFoundError: No module named 'psycopg'`:** Ensure your `.crud-env` virtual environment is active and run `pip install "psycopg[binary]"`.
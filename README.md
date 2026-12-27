Tusk — Local Setup Guide (macOS & Windows)

Step-by-step instructions to set up and run Tusk (React + Vite + FastAPI + PostgreSQL) locally on macOS or Windows.

Prerequisites

Install the following on your machine before starting:

Python 3.11+ (tested on Python 3.13)

Node.js 20+ (includes npm)

PostgreSQL 15+

Git

Setup on macOS

1. Install & Start PostgreSQL

# Install PostgreSQL with Homebrew
brew install postgresql@15

# Start the PostgreSQL service
brew services start postgresql@15

# Create the database
createdb taskdb

# Verify connection
psql -d taskdb -c "SELECT version();"


2. Backend Setup (FastAPI)

From the project root (tusk-crud-app/):

# Create & activate virtual environment
python3 -m venv .crud-env
source .crud-env/bin/activate

# Install backend dependencies
cd backend
pip install -r requirements.txt

# Set database URL
export DATABASE_URL="postgresql://$(whoami)@localhost:5432/taskdb"

# Start the FastAPI server
uvicorn main:app --reload


API Base URL: http://127.0.0.1:8000

Swagger Docs: http://127.0.0.1:8000/docs

3. Frontend Setup (React + Vite)

Open a new terminal, navigate to frontend/:

cd frontend
npm install
npm run dev


App URL: http://localhost:5173

4. Running Tests (macOS)

Backend (pytest) — from backend/ with .crud-env activated:

# SQLite test engine (PostgreSQL-specific view tests skip cleanly)
python -m pytest -q

# Full suite against PostgreSQL
TEST_DATABASE_URL="postgresql://$(whoami)@localhost:5432/taskdb" python -m pytest -q


Frontend (Vitest) — from frontend/:

npx vitest run


Setup on Windows (PowerShell)

1. Install & Start PostgreSQL

Download and run the PostgreSQL 15+ installer from postgresql.org/download/windows.

During setup, set a password for the postgres superuser and leave the port at 5432.

Add PostgreSQL's bin folder (e.g., C:\Program Files\PostgreSQL\15\bin) to your System PATH if it isn't already.

Open PowerShell and create the database:

# Create the database (enter your postgres password when prompted)
createdb -U postgres taskdb

# Verify connection
psql -U postgres -d taskdb -c "SELECT version();"


2. Backend Setup (FastAPI)

From the project root (tusk-crud-app\):

# Create & activate virtual environment
python -m venv .crud-env
.\.crud-env\Scripts\Activate.ps1

# Install backend dependencies
cd backend
pip install -r requirements.txt

# Set database URL (replace YOUR_PASSWORD with your postgres password)
$env:DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/taskdb"

# Start the FastAPI server
uvicorn main:app --reload


Note: If PowerShell blocks script execution when activating .crud-env, run Set-ExecutionPolicy -Scope CurrentUser RemoteSigned once and retry.

API Base URL: http://127.0.0.1:8000

Swagger Docs: http://127.0.0.1:8000/docs

3. Frontend Setup (React + Vite)

Open a new PowerShell window, navigate to frontend\:

cd frontend
npm install
npm run dev


App URL: http://localhost:5173

4. Running Tests (Windows)

Backend (pytest) — from backend\ with .crud-env activated:

# SQLite test engine (PostgreSQL-specific view tests skip cleanly)
python -m pytest -q

# Full suite against PostgreSQL
$env:TEST_DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/taskdb"
python -m pytest -q


Frontend (Vitest) — from frontend\:

npx vitest run
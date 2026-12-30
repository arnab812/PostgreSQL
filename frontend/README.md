Quickest way (PowerShell, from D:\FS\PostgreSQL)
.\run-local.ps1
This loads .env (including DATABASE_URL), starts PostgreSQL if it isn't running, and opens the backend (:8000) and frontend (:5173) in two separate PowerShell windows.
Manual commands (two terminals)
Backend — from D:\FS\PostgreSQL:
. .\setup-env.ps1                 # dot-source to load DATABASE_URL into this session
Set-Location backend
& .\.crud-env\Scripts\python.exe -m uvicorn main:app --reload
(Or use python -m uvicorn main:app --reload if the venv is activated via .\backend\.crud-env\Scripts\Activate.ps1.)
Frontend — in a second terminal:
Set-Location frontend
npm install      # only needed the first time; node_modules is already present
npm run dev
URLs
Service	URL
API	http://127.0.0.1:8000
Swagger docs	http://127.0.0.1:8000/docs
React/Vite app	http://localhost:5173
If PostgreSQL isn't running when starting manually: .\start-postgres.ps1 (and .\stop-postgres.ps1 to stop it). Note that the backend needs DATABASE_URL set — setup-env.ps1 reads it from .env, otherwise backend/database.py falls back to a default local user URL.
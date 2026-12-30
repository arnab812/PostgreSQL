# Launch Tusk backend (FastAPI :8000) and frontend (Vite :5173) in separate windows.
. (Join-Path $PSScriptRoot 'setup-env.ps1')
& (Join-Path $PSScriptRoot 'start-postgres.ps1')
$backend = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$python = Join-Path $backend '.crud-env\Scripts\python.exe'
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit','-Command',"Set-Location '$backend'; & '$python' -m uvicorn main:app --reload") -WorkingDirectory $backend -WindowStyle Normal
Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit','-Command',"Set-Location '$frontend'; npm run dev") -WorkingDirectory $frontend -WindowStyle Normal
"Backend: http://127.0.0.1:8000 (docs: /docs) | Frontend: http://localhost:5173"

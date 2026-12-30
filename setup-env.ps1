# Load local development environment for Tusk (D: drive).
# Usage: . .\setup-env.ps1   (dot-source so variables stay in your session)
$envFile = Join-Path $PSScriptRoot '.env'
if (!(Test-Path $envFile)) {
    throw "Missing $envFile"
}
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*#' -or [string]::IsNullOrWhiteSpace($line)) { continue }
    $key, $value = $line -split '=', 2
    [Environment]::SetEnvironmentVariable($key.Trim(), $value.Trim(), 'Process')
}
if ($env:PG_HOME -and (Test-Path "$env:PG_HOME\bin")) {
    $env:PATH = "$env:PG_HOME\bin;$env:PATH"
}
"Loaded NexaOS environment (DATABASE_URL -> Neon neondb, TEST_DATABASE_URL -> localhost taskdb_test)."

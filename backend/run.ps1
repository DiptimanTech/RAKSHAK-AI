$ErrorActionPreference = "Stop"
Set-Location -LiteralPath $PSScriptRoot

$projectPython = Join-Path (Split-Path -Parent $PSScriptRoot) '.venv312\Scripts\python.exe'
$python = 'python'
if (-not $env:VIRTUAL_ENV -and (Test-Path -LiteralPath $projectPython -PathType Leaf)) {
    $python = $projectPython
}

& $python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
exit $LASTEXITCODE

$ErrorActionPreference = "Stop"
$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $scriptRoot
Push-Location -LiteralPath $projectRoot
try {
  $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
  & (Join-Path $scriptRoot 'deploy-cloudflare-interactive.ps1') -ExpectedCommit HEAD -ExpectedVersion $version
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
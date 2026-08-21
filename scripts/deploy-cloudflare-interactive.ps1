$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeNode = "C:\Users\milad\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
$runtimeBin = "C:\Users\milad\.cache\codex-runtimes\codex-primary-runtime\dependencies\bin\fallback"
$env:Path = "$runtimeNode;$runtimeBin;$env:Path"

Write-Host "BPA ERP - Cloudflare deployment" -ForegroundColor Cyan
Write-Host "Paste the Cloudflare API token created with Workers/D1/R2 permissions." -ForegroundColor Yellow
$secureToken = Read-Host "API token" -AsSecureString
$tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)

try {
  $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
  if ([string]::IsNullOrWhiteSpace($plainToken)) { throw "API token is empty." }

  # Store only in the current Windows user profile; never in the repository.
  [Environment]::SetEnvironmentVariable("CLOUDFLARE_API_TOKEN", $plainToken, "User")
  $env:CLOUDFLARE_API_TOKEN = $plainToken

  Set-Location -LiteralPath $projectRoot
  pnpm exec wrangler deploy --config wrangler.production.jsonc
  if ($LASTEXITCODE -ne 0) { throw "Deployment failed (exit code $LASTEXITCODE)." }

  Write-Host "Deployment completed successfully." -ForegroundColor Green
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
} finally {
  if ($tokenPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)
  }
  $plainToken = $null
  $secureToken = $null
}

Read-Host "Press Enter to close"

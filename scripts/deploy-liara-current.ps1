$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $taskRoot
try {
    & pnpm run verify:release
    if ($LASTEXITCODE -ne 0) { throw 'Release verification failed; production was not changed.' }
    & node scripts/prepare-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Code-only packaging failed; production was not changed.' }
    & node scripts/publish-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Liara publication not confirmed. Check its private receipt before retrying.' }
} finally { Pop-Location }

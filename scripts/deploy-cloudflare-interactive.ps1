param(
  [Parameter(Mandatory = $true)][string]$ExpectedCommit,
  [Parameter(Mandatory = $true)][string]$ExpectedVersion
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeNode = "C:\Users\milad\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin"
$runtimeBin = "C:\Users\milad\.cache\codex-runtimes\codex-primary-runtime\dependencies\bin\fallback"
$env:Path = "$runtimeNode;$runtimeBin;$env:Path"

$tokenPointer = [IntPtr]::Zero
$secureToken = $null
$plainToken = $null
$previousProcessToken = $env:CLOUDFLARE_API_TOKEN
$deploymentExitCode = 0

function Publish-VerifiedRelease {
  node scripts/deploy-production.mjs --prepared
  $publishExit = $LASTEXITCODE
  if ($publishExit -eq 78) {
    Write-Host "Netafraz upload needs the existing panel password or an existing login key. Input is hidden and is not saved." -ForegroundColor Yellow
    $panelSecure = Read-Host "Netafraz (avancosm) password/key" -AsSecureString
    $panelPointer = [IntPtr]::Zero
    try {
      $panelPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($panelSecure)
      $panelPlain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($panelPointer)
      if ([string]::IsNullOrWhiteSpace($panelPlain)) { throw "Netafraz credential is empty. Cloudflare was not deployed." }
      $start = New-Object System.Diagnostics.ProcessStartInfo
      $start.FileName = (Get-Command node.exe -ErrorAction Stop).Source
      $start.Arguments = '"' + (Join-Path $PSScriptRoot 'deploy-production.mjs') + '" --prepared --credentials-stdin'
      $start.WorkingDirectory = $projectRoot
      $start.UseShellExecute = $false
      $start.CreateNoWindow = $true
      $start.RedirectStandardInput = $true
      $process = [System.Diagnostics.Process]::Start($start)
      $process.StandardInput.WriteLine((@{ username = 'avancosm'; password = $panelPlain } | ConvertTo-Json -Compress))
      $process.StandardInput.Close()
      $panelPlain = $null
      $process.WaitForExit()
      $publishExit = $process.ExitCode
      $process.Dispose()
    } finally {
      $panelPlain = $null
      if ($panelPointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($panelPointer) }
      $panelSecure.Dispose()
    }
  }
  if ($publishExit -ne 0) { throw "Unified Netafraz/Cloudflare publication failed (exit $publishExit). Read the error above." }
}
Push-Location -LiteralPath $projectRoot

try {
  $releaseCommit = (git rev-parse HEAD).Trim()
  if ($LASTEXITCODE -ne 0) { throw "Cannot read the current git commit." }
  $expectedCommitResolved = $ExpectedCommit.Trim()
  if ($expectedCommitResolved -in @('HEAD', 'head', 'CURRENT', 'current', '.')) {
    $expectedCommitResolved = $releaseCommit
  } else {
    $resolvedCandidate = (git rev-parse $expectedCommitResolved 2>$null).Trim()
    if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($resolvedCandidate)) {
      $expectedCommitResolved = $resolvedCandidate
    }
  }
  if ($releaseCommit -ne $expectedCommitResolved) { throw "Wrong checkout. Expected commit $ExpectedCommit ($expectedCommitResolved)." }
  git diff --quiet HEAD
  if ($LASTEXITCODE -ne 0) { throw "Tracked files have uncommitted changes. Deployment stopped." }
  $releaseVersion = (Get-Content package.json -Raw | ConvertFrom-Json).version
  if ($releaseVersion -ne $ExpectedVersion) { throw "Version mismatch: $releaseVersion instead of $ExpectedVersion." }

  Write-Host "BPA ERP $releaseVersion - Cloudflare deployment" -ForegroundColor Cyan
  Write-Host "Commit: $releaseCommit"
  # Fail before building or asking for a token when deployment DNS is unavailable.
  foreach ($apiHostname in @('api.cloudflare.com', 'dash.cloudflare.com')) {
    try { [System.Net.Dns]::GetHostAddresses($apiHostname) | Out-Null }
    catch { throw "Cannot resolve $apiHostname. Check this computer's connection/VPN and retry. No database or Worker change was started." }
  }
  pnpm run verify:release
  if ($LASTEXITCODE -ne 0) { throw "Release verification failed (exit code $LASTEXITCODE). No deployment was started." }

  # JSON mode exits nonzero when signed out; plain whoami can return success.
  pnpm exec wrangler whoami --json
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Token needs Workers deployment permissions AND Account > D1 > Edit for this account." -ForegroundColor Yellow
    Write-Host "Paste the API token. It stays in this process only." -ForegroundColor Yellow
    $secureToken = Read-Host "API token" -AsSecureString
    $tokenPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    $plainToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($tokenPointer)
    if ([string]::IsNullOrWhiteSpace($plainToken)) { throw "API token is empty." }
    $env:CLOUDFLARE_API_TOKEN = $plainToken
  }

  # Additive and idempotent schema required by the new QC sampling rows.
  pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file drizzle/0046_qc_inspection_visits.sql --yes
  if ($LASTEXITCODE -ne 0) { throw "Database migration failed. Read the Wrangler error above: hostname/DNS errors need a working connection; only Authentication error 10000 requires checking Account > D1 > Edit. Worker deployment was NOT started." }

  pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file drizzle/0047_qc_definition_guards.sql --yes
  if ($LASTEXITCODE -ne 0) { throw "QC definition migration failed. Worker deployment was NOT started." }

  pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file drizzle/0049_module_record_helpers.sql --yes
  if ($LASTEXITCODE -ne 0) { throw "Module helper migration failed. Worker deployment was NOT started." }

  pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file drizzle/0050_record_operation_details.sql --yes
  if ($LASTEXITCODE -ne 0) { throw "Production details migration failed. Worker deployment was NOT started." }

  node scripts/prepare-qc-schema.mjs
  if ($LASTEXITCODE -ne 0) { throw "QC trace schema preparation failed. Worker deployment was NOT started." }

  # Period guards and the single stapler-output source are required by 0.20.0.
  # Existing operations are preserved; these files only add structures/guards.
  foreach ($releaseMigration in @('0051_production_period_guards.sql', '0052_stapler_output_sources.sql', '0053_stapler_unassigned_sources.sql', '0054_operation_requests.sql', '0055_operation_cancellations.sql')) {
    pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file (Join-Path 'drizzle' $releaseMigration) --yes
    if ($LASTEXITCODE -ne 0) { throw "Release migration $releaseMigration failed. Worker deployment was NOT started." }
  }

  node scripts/prepare-payroll-schema.mjs
  if ($LASTEXITCODE -ne 0) { throw "Payroll schema preparation failed. Worker deployment was NOT started." }

  foreach ($qcReleaseFile in @('0059_qc_manual_trace_forms.sql', '0058_qc_in_process_operations.sql', '0060_qc_product_reports.sql')) {
    pnpm exec wrangler d1 execute bpa-erp-db --remote --config wrangler.production.jsonc --file (Join-Path 'drizzle' $qcReleaseFile) --yes
    if ($LASTEXITCODE -ne 0) { throw "QC release migration $qcReleaseFile failed. Worker deployment was NOT started." }
  }

  node scripts/prepare-qc-source-schema.mjs
  if ($LASTEXITCODE -ne 0) { throw "QC source and stop schema preparation failed. Worker deployment was NOT started." }

  node scripts/prepare-finance-schema.mjs
  if ($LASTEXITCODE -ne 0) { throw "Finance schema preparation failed. Worker deployment was NOT started." }

  node scripts/prepare-injection-plan-schema.mjs --apply
  if ($LASTEXITCODE -ne 0) { throw "Injection program schema preparation failed. Worker deployment was NOT started." }

  Publish-VerifiedRelease

  Write-Host "Deployment completed successfully." -ForegroundColor Green
} catch {
  $deploymentExitCode = 1
  Write-Host $_.Exception.Message -ForegroundColor Red
} finally {
  if ($tokenPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($tokenPointer)
  }
  $plainToken = $null
  if ($secureToken) { $secureToken.Dispose() }
  $secureToken = $null
  $env:CLOUDFLARE_API_TOKEN = $previousProcessToken
  $previousProcessToken = $null
  Pop-Location
}

Read-Host "Press Enter to close"
exit $deploymentExitCode

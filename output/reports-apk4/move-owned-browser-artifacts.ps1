$ErrorActionPreference = 'Stop'
$taskWorkspace = (Get-Location).ProviderPath.TrimEnd('\')
$taskSummary = Get-Content -LiteralPath 'output/reports-apk4/browser-final/summary.json' -Raw | ConvertFrom-Json
if (-not $taskSummary.finished -or $taskSummary.interrupted -or $taskSummary.tests.Count -ne $taskSummary.files.Count) { throw 'Full browser runner must be finished before moving generated artifacts' }
$taskSources = @('.superpowers/sdd/2026-10-28-selected-backlog-1456/task5-counterparties-1440.png','.superpowers/sdd/2026-10-28-selected-backlog-1456/task5-counterparties-390.png')
$taskRecords = @()
foreach ($taskRelative in $taskSources) {
  $taskSource = (Resolve-Path -LiteralPath (Join-Path $taskWorkspace $taskRelative)).ProviderPath
  $taskDestination = [System.IO.Path]::GetFullPath((Join-Path $taskWorkspace ('output/reports-apk4/browser-final/finance-counterparties-artifacts/'+[System.IO.Path]::GetFileName($taskRelative))))
  foreach ($taskPath in @($taskSource,$taskDestination)) { if (-not $taskPath.StartsWith($taskWorkspace+'\',[System.StringComparison]::OrdinalIgnoreCase)) { throw 'Resolved artifact path escapes intended workspace' } }
  if (Test-Path -LiteralPath $taskDestination) { throw 'Do not overwrite existing destination evidence' }
  $taskInfo = Get-Item -LiteralPath $taskSource
  $taskRecords += [ordered]@{ source=$taskSource; destination=$taskDestination; sha256Before=(Get-FileHash -LiteralPath $taskSource -Algorithm SHA256).Hash; sha256After=$null; bytes=$taskInfo.Length; originalLastWriteTime=$taskInfo.LastWriteTime.ToString('o'); status='verified planned' }
}
$taskProofPath = Join-Path $taskWorkspace 'output/reports-apk4/browser-artifact-move-proof.json'
$taskRecords | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $taskProofPath -Encoding utf8
foreach ($taskRecord in $taskRecords) {
  $taskDestinationDirectory = [System.IO.Path]::GetDirectoryName($taskRecord.destination)
  $null = New-Item -ItemType Directory -Path $taskDestinationDirectory -Force
  Move-Item -LiteralPath $taskRecord.source -Destination $taskRecord.destination
  $taskRecord.sha256After = (Get-FileHash -LiteralPath $taskRecord.destination -Algorithm SHA256).Hash
  if ($taskRecord.sha256After -ne $taskRecord.sha256Before) { throw 'Artifact hash mismatch after exact owned move' }
  $taskRecord.status = 'moved; bytes preserved'
  $taskRecords | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $taskProofPath -Encoding utf8
}
Write-Output 'Exactly two owned browser PNGs moved inside workspace with identical SHA256; original empty directories preserved.'

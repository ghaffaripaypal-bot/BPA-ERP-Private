$ErrorActionPreference = 'Stop'
$taskSnapshot = @(Get-CimInstance Win32_Process)
$taskRoots = @($taskSnapshot | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'output[\\/]reports-apk4[\\/]run-final-unit\.mjs(?:["\s]|$)' })
if ($taskRoots.Count -ne 1) { throw "Expected exactly one owned final-unit wrapper, found $($taskRoots.Count)" }
$taskRoot = $taskRoots[0]
$taskParent = $taskSnapshot | Where-Object ProcessId -eq $taskRoot.ParentProcessId
if ($null -eq $taskParent -or $taskParent.CommandLine -notmatch 'hash-final-gate-source\.py' -or $taskParent.CommandLine -notmatch 'run-final-unit\.mjs') { throw 'Owned wrapper parent command does not match launched gate command' }
$taskIds = [System.Collections.Generic.HashSet[int]]::new()
$null = $taskIds.Add([int]$taskRoot.ProcessId)
do {
  $taskAdded = $false
  foreach ($taskProcess in $taskSnapshot) {
    if ($taskIds.Contains([int]$taskProcess.ParentProcessId) -and $taskIds.Add([int]$taskProcess.ProcessId)) { $taskAdded = $true }
  }
} while ($taskAdded)
$taskProof = [ordered]@{ createdAt=(Get-Date -Format o); reason='Confirmed authorized final-review fix invalidates pre-fix freeze; preserve partial run as INTERRUPTED NOT PASS'; root=[ordered]@{pid=$taskRoot.ProcessId;parentPid=$taskRoot.ParentProcessId;command=$taskRoot.CommandLine;parentCommand=$taskParent.CommandLine}; capturedProcesses=@($taskSnapshot | Where-Object { $taskIds.Contains([int]$_.ProcessId) } | Select-Object ProcessId,ParentProcessId,Name); remainingCount=$null }
$taskProof | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath 'output/reports-apk4/pre-fix-unit-cancelled-processes.json' -Encoding utf8
& taskkill.exe /PID $taskRoot.ProcessId /T /F
if ($LASTEXITCODE -ne 0) { throw "Owned tree termination failed: $LASTEXITCODE" }
Start-Sleep -Seconds 1
$taskRemaining = @(Get-CimInstance Win32_Process | Where-Object { $taskIds.Contains([int]$_.ProcessId) })
$taskProof.remainingCount = $taskRemaining.Count
$taskProof | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath 'output/reports-apk4/pre-fix-unit-cancelled-processes.json' -Encoding utf8
if ($taskRemaining.Count -ne 0) { throw 'Captured owned descendants remain; inspect before any further action' }
Write-Output "Owned PID $($taskRoot.ProcessId) and captured descendants stopped; remaining=0; pre-fix run INTERRUPTED NOT PASS"

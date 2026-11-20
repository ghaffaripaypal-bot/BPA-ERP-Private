param([switch] $ForceGate)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$productionOrigin = 'https://erp.evotecmed.com'
$versionPattern = '(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)'

# A passed release gate (verify:release) is recorded in a receipt so an identical tree is not
# re-tested when a deploy is retried. Receipts live in the git-ignored output/ folder.
$gateDirectory = if ($env:BPA_RELEASE_GATE_DIR) { $env:BPA_RELEASE_GATE_DIR } else { Join-Path $taskRoot 'output/release-gate' }
# Only these paths may differ between a receipt's tree and HEAD: they are not part of the
# application build or of the packaged release.
$gateAllowedPaths = @('scripts/deploy-liara-current.ps1', 'scripts/release-gate-dist-fingerprint.mjs')
$gateAllowedPatterns = @('^tests/deploy-[^/]+\.guard\.test\.ps1$', '^docs/')
$script:releaseCandidate = $null

function Read-ReleaseGit([string[]] $Arguments, [string] $Failure) {
    $result = & git @Arguments 2>$null
    if ($LASTEXITCODE -ne 0) { throw $Failure }
    $result
}

function Read-CleanMaster {
    $branch = Read-ReleaseGit @('symbolic-ref', '--quiet', '--short', 'HEAD') 'Production requires the master branch.'
    if ($branch -cne 'master') { throw 'Production requires the master branch.' }
    $changes = @(Read-ReleaseGit @('--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none') 'Cannot check worktree status.')
    if ($changes.Count) { throw 'The master worktree has uncommitted changes or untracked files.' }
    $commit = Read-ReleaseGit @('rev-parse', '--verify', 'HEAD') 'Cannot verify the master commit.'
    if ($commit -cnotmatch '^[a-f0-9]{40}$') { throw 'Cannot verify the master commit.' }
    $commit
}

function Read-RemoteMaster([string] $Remote) {
    $terminalPrompt = $env:GIT_TERMINAL_PROMPT
    $credentialPrompt = $env:GCM_INTERACTIVE
    try {
        $env:GIT_TERMINAL_PROMPT = '0'
        $env:GCM_INTERACTIVE = 'Never'
        $lines = @(Read-ReleaseGit @('ls-remote', '--exit-code', $Remote, 'refs/heads/master') "Cannot read remote $Remote/master.")
    } finally {
        $env:GIT_TERMINAL_PROMPT = $terminalPrompt
        $env:GCM_INTERACTIVE = $credentialPrompt
    }
    if ($lines.Count -ne 1 -or $lines[0] -cnotmatch '^(?<commit>[a-f0-9]{40})\trefs/heads/master$') {
        throw "Cannot verify remote $Remote/master."
    }
    $Matches.commit
}

function Read-ProductionPage([string] $Path) {
    $ProgressPreference = 'SilentlyContinue'
    try {
        # The path is either fixed or restricted to an initial, same-origin page chunk.
        $response = Invoke-WebRequest -Uri ([uri]($productionOrigin + $Path)) -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0 -Headers @{'Cache-Control' = 'no-cache'; Pragma = 'no-cache'}
        if ([int]$response.StatusCode -ne 200) { throw 'Unexpected response status.' }
        [string]$response.Content
    } catch {
        throw "Cannot read Live version evidence from the production site ($Path)."
    }
}

function Read-LiveVersion {
    $health = Read-ProductionPage '/healthz' | ConvertFrom-Json
    if ($health.ok -ne $true -or $health.environment -cne 'liara-production') {
        throw 'Cannot verify the Live production host.'
    }
    $html = Read-ProductionPage '/'
    $assetPaths = @([regex]::Matches($html, '<(?:script|link)\b[^>]*?\s(?:src|href)\s*=\s*["''](?<path>/_next/static/chunks/page-[A-Za-z0-9_-]+\.js)["'']') |
        ForEach-Object { $_.Groups['path'].Value } | Sort-Object -Unique)
    if ($assetPaths.Count -ne 1) { throw 'Cannot identify the unique Live application page chunk.' }

    # Read the literal or binding used in the actual version label, not arbitrary
    # version strings for packages that happen to be present in a shared asset.
    $asset = Read-ProductionPage $assetPaths[0]
    $quote = '["''`]'
    $labelPattern = $quote + 'BPA ERP \u00b7 v' + $quote + '\s*,\s*(?:' + $quote + '(?<version>' + $versionPattern + ')' + $quote +
        '|(?<symbol>[A-Za-z_$][A-Za-z_0-9$]*))\s*\]'
    $labels = [regex]::Matches($asset, $labelPattern)
    if (!$labels.Count) { throw 'Cannot identify the Live application version label.' }
    $versions = @(foreach ($label in $labels) {
        if ($label.Groups['version'].Success) { $label.Groups['version'].Value; continue }
        $binding = [regex]::Escape($label.Groups['symbol'].Value)
        $assignmentPattern = '(?<![A-Za-z_0-9$.])' + $binding + '\s*=\s*' + $quote + '(?<version>' + $versionPattern + ')' + $quote
        $assignments = @([regex]::Matches($asset, $assignmentPattern) |
            ForEach-Object { $_.Groups['version'].Value } | Sort-Object -Unique)
        if ($assignments.Count -ne 1) { throw 'Cannot resolve a unique Live application version binding.' }
        $assignments[0]
    })
    $uniqueVersions = @($versions | Sort-Object -Unique)
    if ($uniqueVersions.Count -ne 1) { throw 'The Live application reports ambiguous versions.' }
    $uniqueVersions[0]
}

function Assert-ProductionReady([string] $ExpectedCommit) {
    $commit = Read-CleanMaster
    if ($ExpectedCommit -and $commit -cne $ExpectedCommit) {
        throw 'The master commit changed after release verification.'
    }

    $remotes = @(Read-ReleaseGit @('remote') 'Cannot inspect Git remotes.')
    if ($remotes -ccontains 'github') {
        $remoteCommit = Read-RemoteMaster 'github'
        if (($remotes -ccontains 'origin') -and (Read-RemoteMaster 'origin') -cne $remoteCommit) {
            throw 'Remote github/master and origin/master disagree.'
        }
    } elseif ($remotes -ccontains 'origin') {
        $remoteCommit = Read-RemoteMaster 'origin'
    } else {
        throw 'The github or origin remote is required.'
    }
    if ($commit -cne $remoteCommit) { throw 'Local master is out of sync with remote master.' }

    $package = (Read-ReleaseGit @('show', 'HEAD:package.json') 'Cannot read the committed package version.') -join "`n" | ConvertFrom-Json
    $candidate = $package.version
    $pageSource = (Read-ReleaseGit @('show', 'HEAD:app/page.tsx') 'Cannot read the committed UI version.') -join "`n"
    $uiVersion = [regex]::Matches($pageSource, '(?m)^\s*const APP_VERSION\s*=\s*["''](?<version>' + $versionPattern + ')["'']\s*;?\s*$')
    if ($candidate -isnot [string] -or $candidate -cnotmatch ('\A' + $versionPattern + '\z') -or
        $uiVersion.Count -ne 1 -or $candidate -cne $uiVersion[0].Groups['version'].Value) {
        throw 'Committed package.json and app/page.tsx must have the same valid release version.'
    }

    $script:releaseCandidate = $candidate
    $live = Read-LiveVersion
    if ([version]$candidate -lt [version]$live) { throw "Candidate version $candidate is lower than Live $live." }
    if ($candidate -ceq $live) { throw "Candidate version must be newer than Live $live." }
    if ((Read-CleanMaster) -cne $commit) { throw 'The master commit changed during release preflight.' }
    Write-Host "Production preflight passed for master $commit (candidate $candidate, Live $live)."
    $commit
}

function Read-NodeMajor {
    $text = (@(& node --version) -join '').Trim()
    if ($LASTEXITCODE -ne 0 -or $text -cnotmatch '^v(?<major>[0-9]+)\.[0-9]+\.[0-9]+') { throw 'Cannot read the Node version.' }
    $Matches.major
}

function Read-DistFingerprint {
    $text = (@(& node scripts/release-gate-dist-fingerprint.mjs dist) -join '').Trim()
    if ($LASTEXITCODE -ne 0 -or $text -cnotmatch '^[a-f0-9]{64}$') { throw 'Cannot fingerprint the build output.' }
    $text
}

function Test-GateReceiptShape($Receipt) {
    if ($null -eq $Receipt -or $null -eq $Receipt.tests) { return $false }
    $counts = @($Receipt.tests.tests, $Receipt.tests.pass, $Receipt.tests.fail, $Receipt.tests.cancelled, $Receipt.tests.skipped)
    foreach ($count in $counts) { if ($count -isnot [int] -and $count -isnot [long]) { return $false } }
    $Receipt.schema -eq 1 -and $Receipt.gate -ceq 'verify:release' -and
        $Receipt.commit -is [string] -and $Receipt.commit -cmatch '^[a-f0-9]{40}$' -and
        $Receipt.tree -is [string] -and $Receipt.tree -cmatch '^[a-f0-9]{40}$' -and
        $Receipt.distSha -is [string] -and $Receipt.distSha -cmatch '^[a-f0-9]{64}$' -and
        $Receipt.nodeMajor -is [string] -and $Receipt.nodeMajor -cmatch '^[0-9]+$' -and
        $Receipt.tests.tests -gt 0 -and $Receipt.tests.pass -gt 0 -and $Receipt.tests.fail -eq 0 -and $Receipt.tests.cancelled -eq 0
}

function Test-GateDifferencesAllowed([string] $ReceiptTree, [string] $HeadTree) {
    $global:LASTEXITCODE = 0
    $names = @(& git diff --name-only --no-renames $ReceiptTree $HeadTree 2>$null)
    if ($LASTEXITCODE -ne 0) { return $false }
    foreach ($name in $names) {
        $allowed = $gateAllowedPaths -ccontains $name
        foreach ($pattern in $gateAllowedPatterns) { if ($name -cmatch $pattern) { $allowed = $true } }
        if (!$allowed) { return $false }
    }
    $true
}

function Find-ReusableGateReceipt([string] $HeadTree) {
    if (!(Test-Path -LiteralPath $gateDirectory -PathType Container)) { return $null }
    $nodeMajor = Read-NodeMajor
    $distSha = $null
    $files = @(Get-ChildItem -LiteralPath $gateDirectory -Filter '*.json' -File | Sort-Object LastWriteTimeUtc -Descending)
    foreach ($file in $files) {
        try { $receipt = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json } catch { continue }
        if (!(Test-GateReceiptShape $receipt)) { continue }
        if ($receipt.nodeMajor -cne $nodeMajor) { continue }
        if ($receipt.tree -cne $HeadTree -and !(Test-GateDifferencesAllowed $receipt.tree $HeadTree)) { continue }
        if ($null -eq $distSha) { try { $distSha = Read-DistFingerprint } catch { return $null } }
        if ($receipt.distSha -cne $distSha) { continue }
        return [pscustomobject]@{Name = $file.Name; Receipt = $receipt; Exact = ($receipt.tree -ceq $HeadTree)}
    }
    $null
}

function Invoke-ReleaseGate {
    $summary = @{}
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & pnpm run verify:release 2>&1 | ForEach-Object {
            $line = [string]$_
            Write-Host $line
            if ($line -cmatch '^(?:\S+\s+)?(?<name>tests|pass|fail|cancelled|skipped)\s+(?<count>[0-9]+)\s*$') { $summary[$Matches.name] = [int]$Matches.count }
        }
    } finally { $ErrorActionPreference = $previous }
    if ($LASTEXITCODE -ne 0) { throw 'Release verification failed; production was not changed.' }
    $summary
}

function Write-GateReceipt([string] $Commit, $Summary) {
    foreach ($name in 'tests', 'pass', 'fail', 'cancelled', 'skipped') {
        if (!$Summary.ContainsKey($name)) { Write-Warning 'The release gate printed no complete test summary; no gate receipt was written.'; return }
    }
    if ($Summary.tests -le 0 -or $Summary.pass -le 0 -or $Summary.fail -ne 0 -or $Summary.cancelled -ne 0) {
        Write-Warning 'The release gate summary is not a clean pass; no gate receipt was written.'; return
    }
    if ((Read-CleanMaster) -cne $Commit) { Write-Warning 'The master commit changed after the gate; no gate receipt was written.'; return }
    $tree = Read-ReleaseGit @('rev-parse', '--verify', 'HEAD^{tree}') 'Cannot verify the master tree.'
    $nodeVersion = (@(& node --version) -join '').Trim()
    $receipt = [ordered]@{
        schema = 1; gate = 'verify:release'; commit = $Commit; tree = $tree; version = $script:releaseCandidate
        nodeVersion = $nodeVersion; nodeMajor = (Read-NodeMajor); distSha = (Read-DistFingerprint)
        tests = [ordered]@{tests = $Summary.tests; pass = $Summary.pass; fail = $Summary.fail; cancelled = $Summary.cancelled; skipped = $Summary.skipped}
        completedAt = (Get-Date).ToString('o')
    }
    $null = New-Item -ItemType Directory -Force -Path $gateDirectory
    $target = Join-Path $gateDirectory ($Commit + '.json')
    $temporary = $target + '.tmp'
    [System.IO.File]::WriteAllText($temporary, (($receipt | ConvertTo-Json -Depth 4) + "`n"), (New-Object System.Text.UTF8Encoding $false))
    Move-Item -LiteralPath $temporary -Destination $target -Force
    Write-Host "Gate receipt written for $Commit ($($Summary.pass) passed, $($Summary.fail) failed, $($Summary.skipped) skipped)."
}

Push-Location -LiteralPath $taskRoot
try {
    $verifiedCommit = Assert-ProductionReady
    $reusable = $null
    if ($ForceGate) {
        Write-Host 'ForceGate: running the full release gate.'
    } else {
        $headTree = Read-ReleaseGit @('rev-parse', '--verify', 'HEAD^{tree}') 'Cannot verify the master tree.'
        $reusable = Find-ReusableGateReceipt $headTree
    }
    if ($reusable) {
        $kind = if ($reusable.Exact) { 'identical tree' } else { 'only deploy-script, guard-test and docs differences' }
        Write-Host ("Release gate skipped: reusing gate receipt $($reusable.Name) ($kind; $($reusable.Receipt.tests.pass) tests passed, $($reusable.Receipt.tests.fail) failed at $($reusable.Receipt.completedAt)).")
    } else {
        $gateSummary = Invoke-ReleaseGate
        Write-GateReceipt $verifiedCommit $gateSummary
    }
    & node scripts/prepare-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Code-only packaging failed; production was not changed.' }
    $null = Assert-ProductionReady -ExpectedCommit $verifiedCommit
    & node scripts/publish-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Liara publication not confirmed. Check its private receipt before retrying.' }
} finally { Pop-Location }

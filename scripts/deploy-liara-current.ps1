$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$productionOrigin = 'https://erp.evotecmed.com'
$versionPattern = '(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)'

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

    $live = Read-LiveVersion
    if ([version]$candidate -lt [version]$live) { throw "Candidate version $candidate is lower than Live $live." }
    if ($candidate -ceq $live) { throw "Candidate version must be newer than Live $live." }
    if ((Read-CleanMaster) -cne $commit) { throw 'The master commit changed during release preflight.' }
    Write-Host "Production preflight passed for master $commit (candidate $candidate, Live $live)."
    $commit
}

Push-Location -LiteralPath $taskRoot
try {
    $verifiedCommit = Assert-ProductionReady
    & pnpm run verify:release
    if ($LASTEXITCODE -ne 0) { throw 'Release verification failed; production was not changed.' }
    & node scripts/prepare-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Code-only packaging failed; production was not changed.' }
    $null = Assert-ProductionReady -ExpectedCommit $verifiedCommit
    & node scripts/publish-liara-release.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Liara publication not confirmed. Check its private receipt before retrying.' }
} finally { Pop-Location }

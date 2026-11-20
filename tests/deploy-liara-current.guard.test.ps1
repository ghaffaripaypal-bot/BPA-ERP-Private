$ErrorActionPreference = 'Stop'
$entrypoint = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/deploy-liara-current.ps1'

function git {
    $global:LASTEXITCODE = 0
    if (($args -join ' ') -like 'diff --name-only --no-renames *') {
        if ($fixture.diffFails) { $global:LASTEXITCODE = 1; return }
        return $fixture.diff
    }
    switch ($args -join ' ') {
        'symbolic-ref --quiet --short HEAD' { return $fixture.branch }
        '--no-optional-locks status --porcelain=v1 --untracked-files=all --ignore-submodules=none' {
            if ($fixture.dirty -or ($fixture.dirtyAfterBuild -and $calls.Contains('prepare'))) { return '?? unstaged.txt' }
            return
        }
        'rev-parse --verify HEAD' { return $fixture.commit }
        'rev-parse --verify HEAD^{tree}' { return $fixture.tree }
        'remote' { return $fixture.remotes }
        'ls-remote --exit-code github refs/heads/master' {
            if ($fixture.unreachable) { $global:LASTEXITCODE = 1; return }
            if ($fixture.remoteAdvance -and $calls.Contains('prepare')) { return "$(('2' * 40))$([char]9)refs/heads/master" }
            return "$($fixture.githubCommit)$([char]9)refs/heads/master"
        }
        'ls-remote --exit-code origin refs/heads/master' { return "$($fixture.originCommit)$([char]9)refs/heads/master" }
        'show HEAD:package.json' { return @{version = $fixture.candidate} | ConvertTo-Json -Compress }
        'show HEAD:app/page.tsx' { return ('const APP_VERSION = "' + $fixture.label + '"') }
        default { throw "Unmocked Git operation: $args" }
    }
}

function Invoke-WebRequest {
    param([uri]$Uri, [switch]$UseBasicParsing, $TimeoutSec, $MaximumRedirection, $Headers)
    if ($fixture.httpDown) { throw 'Unreachable' }
    $content = switch -Regex ($Uri.AbsoluteUri) {
        '/healthz$' { '{"ok":true,"environment":"liara-production"}' }
        '/page-release\.js$' {
            if ($fixture.ambiguous) {
                'let v="0.42.0",other="0.43.0";let a=["BPA ERP '+[char]0x00b7+' v",v],b=["BPA ERP '+[char]0x00b7+' v",other];'
            } else {
                'let p=42,v="'+$fixture.live+'",example="99.99.99";let a=["BPA ERP '+[char]0x00b7+' v",v];'
            }
        }
        '^https://erp\.evotecmed\.com/$' { '<link rel="modulepreload" href="/_next/static/chunks/page-release.js">' }
        default { throw "Unmocked HTTP operation: $Uri" }
    }
    return [pscustomobject]@{StatusCode=200;Content=($content -join '')}
}

function pnpm {
    if (($args -join ' ') -ne 'run verify:release') { throw 'Unexpected pnpm action' }
    $calls.Add('verify')
    if ($fixture.summary) {
        "$([char]0x2139) tests 12"
        "$([char]0x2139) pass 11"
        "$([char]0x2139) fail 0"
        "$([char]0x2139) cancelled 0"
        "$([char]0x2139) skipped 1"
    }
    $global:LASTEXITCODE = 0
}

function node {
    $global:LASTEXITCODE = 0
    switch ($args[0]) {
        '--version' { return $fixture.nodeVersion }
        'scripts/release-gate-dist-fingerprint.mjs' { return $fixture.dist }
        'scripts/prepare-liara-release.mjs' { $calls.Add('prepare') }
        'scripts/publish-liara-release.mjs' { $calls.Add('publish') }
        default { throw "Unexpected Node action: $args" }
    }
}

function New-Receipt([hashtable] $Override) {
    $receipt = [ordered]@{
        schema = 1; gate = 'verify:release'; commit = ('4' * 40); tree = ('3' * 40); version = '0.42.1'
        nodeVersion = 'v26.13.1'; nodeMajor = '26'; distSha = ('d' * 64)
        tests = [ordered]@{tests = 12; pass = 11; fail = 0; cancelled = 0; skipped = 1}
        completedAt = '2026-11-20T18:00:00.0000000+03:30'
    }
    foreach ($key in $Override.Keys) { $receipt[$key] = $Override[$key] }
    $receipt
}

$cases = @(
    @{Name='other branch'; Set=@{branch='codex/test'}; Error='master'; Calls=''}
    @{Name='dirty'; Set=@{dirty=$true}; Error='uncommitted'; Calls=''}
    @{Name='remote mismatch'; Set=@{githubCommit=('2' * 40)}; Error='out of sync'; Calls=''}
    @{Name='remotes disagree'; Set=@{remotes=@('github','origin'); originCommit=('2' * 40)}; Error='disagree'; Calls=''}
    @{Name='remote missing'; Set=@{remotes=@('sites')}; Error='remote'; Calls=''}
    @{Name='remote offline'; Set=@{unreachable=$true}; Error='read remote'; Calls=''}
    @{Name='Live offline'; Set=@{httpDown=$true}; Error='Live'; Calls=''}
    @{Name='Live ambiguous'; Set=@{ambiguous=$true}; Error='Live'; Calls=''}
    @{Name='invalid version'; Set=@{candidate='0.43.0-rc.1';label='0.43.0-rc.1'}; Error='version'; Calls=''}
    @{Name='version label drift'; Set=@{candidate='0.42.1';label='0.42.5'}; Error='version'; Calls=''}
    @{Name='downgrade'; Set=@{candidate='0.9.0';label='0.9.0'}; Error='lower'; Calls=''}
    @{Name='same version'; Set=@{candidate='0.42.0';label='0.42.0'}; Error='newer'; Calls=''}
    @{Name='changed during build'; Set=@{dirtyAfterBuild=$true}; Error='uncommitted'; Calls='verify,prepare'}
    @{Name='remote changes during build'; Set=@{remoteAdvance=$true}; Error='out of sync'; Calls='verify,prepare'}
    @{Name='remote origin only'; Set=@{remotes=@('origin')}; Error=''; Calls='verify,prepare,publish'}
    @{Name='matching both remotes'; Set=@{remotes=@('github','origin')}; Error=''; Calls='verify,prepare,publish'}
    @{Name='clean higher version'; Set=@{candidate='0.100.0';label='0.100.0'}; Error=''; Calls='verify,prepare,publish'}
    # Gate receipts: a commit whose tree already passed the full gate is not re-tested.
    @{Name='no receipt runs the full gate and writes one'; Set=@{summary=$true}; Error=''; Calls='verify,prepare,publish'; WritesReceipt=$true}
    @{Name='gate without a test summary writes no receipt'; Set=@{}; Error=''; Calls='verify,prepare,publish'; WritesReceipt=$false}
    @{Name='identical tree reuses the receipt'; Receipts=@(@{}); Error=''; Calls='prepare,publish'; Match='reusing gate receipt'}
    @{Name='only deploy script, guard test and docs differ'; Receipts=@(@{tree=('5' * 40)})
        Set=@{diff=@('scripts/deploy-liara-current.ps1','scripts/release-gate-dist-fingerprint.mjs','tests/deploy-liara-current.guard.test.ps1','docs/operations/development-and-deployment.md')}
        Error=''; Calls='prepare,publish'; Match='reusing gate receipt'}
    @{Name='another file differs'; Receipts=@(@{tree=('5' * 40)}); Set=@{diff=@('scripts/deploy-liara-current.ps1','app/page.tsx')}; Error=''; Calls='verify,prepare,publish'}
    @{Name='look-alike paths are not allowed'; Receipts=@(@{tree=('5' * 40)}); Set=@{diff=@('tests/deploy-liara-current.guard.test.ps1.bak')}; Error=''; Calls='verify,prepare,publish'}
    @{Name='unreadable tree difference'; Receipts=@(@{tree=('5' * 40)}); Set=@{diffFails=$true}; Error=''; Calls='verify,prepare,publish'}
    @{Name='different Node major'; Receipts=@(@{nodeMajor='24'}); Error=''; Calls='verify,prepare,publish'}
    @{Name='build output changed'; Receipts=@(@{distSha=('e' * 64)}); Error=''; Calls='verify,prepare,publish'}
    @{Name='receipt with a failure'; Receipts=@(@{tests=[ordered]@{tests=12;pass=10;fail=1;cancelled=0;skipped=1}}); Error=''; Calls='verify,prepare,publish'}
    @{Name='receipt with an unknown schema'; Receipts=@(@{schema=2}); Error=''; Calls='verify,prepare,publish'}
    @{Name='ForceGate ignores a matching receipt'; Receipts=@(@{}); Args=@{ForceGate=$true}; Error=''; Calls='verify,prepare,publish'; Match='ForceGate'}
    @{Name='receipt cannot bypass preflight'; Receipts=@(@{}); Set=@{dirty=$true}; Error='uncommitted'; Calls=''}
    @{Name='receipt cannot bypass the Live version check'; Receipts=@(@{}); Set=@{candidate='0.42.0';label='0.42.0'}; Error='newer'; Calls=''}
    @{Name='receipt does not skip the final recheck'; Receipts=@(@{}); Set=@{dirtyAfterBuild=$true}; Error='uncommitted'; Calls='prepare'}
)
$gateRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('bpa-gate-guard-' + [guid]::NewGuid().ToString('N'))
$caseNumber = 0
try {
foreach ($case in $cases) {
    $fixture = @{
        branch='master'; commit=('1' * 40); githubCommit=('1' * 40); originCommit=('1' * 40); remotes=@('github')
        candidate='0.42.1'; label='0.42.1'; live='0.42.0'
        tree=('3' * 40); diff=@(); nodeVersion='v26.13.1'; dist=('d' * 64)
    }
    foreach ($key in $case.Set.Keys) { $fixture[$key] = $case.Set[$key] }
    $caseNumber++
    $env:BPA_RELEASE_GATE_DIR = Join-Path $gateRoot "case$caseNumber"
    $receiptIndex = 0
    foreach ($override in $case.Receipts) {
        $null = New-Item -ItemType Directory -Force -Path $env:BPA_RELEASE_GATE_DIR
        $receiptIndex++
        $receipt = New-Receipt $override
        Set-Content -LiteralPath (Join-Path $env:BPA_RELEASE_GATE_DIR "receipt$receiptIndex.json") -Value ($receipt | ConvertTo-Json -Depth 4)
    }
    $calls = [System.Collections.Generic.List[string]]::new()
    $actualError = ''
    $entrypointArguments = if ($case.Args) { $case.Args } else { @{} }
    $transcript = ''
    try { $transcript = (& $entrypoint @entrypointArguments 6>&1 | Out-String) } catch { $actualError = $_.Exception.Message }
    if (($calls -join ',') -ne $case.Calls -or
        ($case.Error -and $actualError -notmatch [regex]::Escape($case.Error)) -or
        (!$case.Error -and $actualError) -or
        ($case.Match -and $transcript -notmatch [regex]::Escape($case.Match)) -or
        (!$case.Match -and $transcript -match 'reusing gate receipt')) {
        throw "Case '$($case.Name)' failed. Calls=$($calls -join ',') Error=$actualError Output=$transcript"
    }
    if ($case.ContainsKey('WritesReceipt')) {
        $written = Join-Path $env:BPA_RELEASE_GATE_DIR ((('1' * 40)) + '.json')
        if ([bool](Test-Path -LiteralPath $written) -ne $case.WritesReceipt) { throw "Case '$($case.Name)' failed: receipt presence was not $($case.WritesReceipt)." }
        if ($case.WritesReceipt) {
            $saved = Get-Content -LiteralPath $written -Raw | ConvertFrom-Json
            if ($saved.commit -cne ('1' * 40) -or $saved.tree -cne ('3' * 40) -or $saved.version -cne '0.42.1' -or $saved.nodeMajor -cne '26' -or
                $saved.distSha -cne ('d' * 64) -or $saved.tests.pass -ne 11 -or $saved.tests.fail -ne 0 -or $saved.tests.skipped -ne 1 -or !$saved.completedAt) {
                throw "Case '$($case.Name)' failed: the saved receipt is incomplete."
            }
        }
    }
}
} finally {
    Remove-Item Env:\BPA_RELEASE_GATE_DIR -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $gateRoot) { Remove-Item -LiteralPath $gateRoot -Recurse -Force }
}
Write-Output "$($cases.Count) deployment guard cases passed using mocks only."

$ErrorActionPreference = 'Stop'
$entrypoint = Join-Path (Split-Path -Parent $PSScriptRoot) 'scripts/deploy-liara-current.ps1'

function git {
    $global:LASTEXITCODE = 0
    switch ($args -join ' ') {
        'symbolic-ref --quiet --short HEAD' { return $fixture.branch }
        '--no-optional-locks status --porcelain=v1 --untracked-files=all --ignore-submodules=none' {
            if ($fixture.dirty -or ($fixture.dirtyAfterBuild -and $calls.Contains('prepare'))) { return '?? unstaged.txt' }
            return
        }
        'rev-parse --verify HEAD' { return $fixture.commit }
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
    $global:LASTEXITCODE = 0
}

function node {
    switch ($args[0]) {
        'scripts/prepare-liara-release.mjs' { $calls.Add('prepare') }
        'scripts/publish-liara-release.mjs' { $calls.Add('publish') }
        default { throw "Unexpected Node action: $args" }
    }
    $global:LASTEXITCODE = 0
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
)
foreach ($case in $cases) {
    $fixture = @{
        branch='master'; commit=('1' * 40); githubCommit=('1' * 40); originCommit=('1' * 40); remotes=@('github')
        candidate='0.42.1'; label='0.42.1'; live='0.42.0'
    }
    foreach ($key in $case.Set.Keys) { $fixture[$key] = $case.Set[$key] }
    $calls = [System.Collections.Generic.List[string]]::new()
    $actualError = ''
    try { & $entrypoint } catch { $actualError = $_.Exception.Message }
    if (($calls -join ',') -ne $case.Calls -or
        ($case.Error -and $actualError -notmatch [regex]::Escape($case.Error)) -or
        (!$case.Error -and $actualError)) {
        throw "Case '$($case.Name)' failed. Calls=$($calls -join ',') Error=$actualError"
    }
}
Write-Output "$($cases.Count) deployment guard cases passed using mocks only."

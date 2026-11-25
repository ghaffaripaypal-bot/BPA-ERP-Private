param(
    [Parameter(Mandatory)]
    [string]$Apk,
    [Parameter(Mandatory)]
    [string]$Dexdump
)

$ErrorActionPreference = 'Stop'
$apkPath = (Resolve-Path -LiteralPath $Apk).Path
$dexdumpPath = (Resolve-Path -LiteralPath $Dexdump).Path
$build = Join-Path $PSScriptRoot '../app/build/notification-task-check'
$scratch = New-Item -ItemType Directory -Path $build -Force
Add-Type -AssemblyName System.IO.Compression.FileSystem

$callSite = $null
$zip = [IO.Compression.ZipFile]::OpenRead($apkPath)
try {
    foreach ($entry in $zip.Entries.Where({ $_.FullName -match '^classes[0-9]*\.dex$' })) {
        $dexPath = Join-Path $scratch.FullName $entry.Name
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $dexPath, $true)
        $method = & $dexdumpPath -d $dexPath | Select-String 'ErpMessagingService.onMessageReceived:' -Context 0,160
        if ($LASTEXITCODE -ne 0) { throw 'DEX inspection failed' }
        if ($method) {
            $index = 0
            foreach ($line in $method.Context.PostContext) {
                if ($line -match 'PendingIntent;\.getActivity:') {
                    $callSite = $method.Context.PostContext[0..($index - 1)] -join "`n"
                    break
                }
                $index++
            }
            break
        }
    }
} finally {
    $zip.Dispose()
}

if (-not $callSite) { throw 'Notification Activity PendingIntent call not found' }
if ($callSite -notmatch 'NoticeTapActivity;') { throw 'Expected internal tap Activity target missing' }
if ($callSite -notmatch '(?s)#int 268435456.*Intent;\.addFlags:') {
    throw 'Notification Activity Intent is missing FLAG_ACTIVITY_NEW_TASK before PendingIntent.getActivity'
}
'Notification Activity launch flag verified in packaged DEX.'

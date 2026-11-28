param(
    [Parameter(Mandatory)]
    [string]$Apk,
    [Parameter(Mandatory)]
    [string]$Aapt2
)

$ErrorActionPreference = 'Stop'
$apkPath = (Resolve-Path -LiteralPath $Apk).Path
$aaptPath = (Resolve-Path -LiteralPath $Aapt2).Path

function Read-ApkDump {
    $output = & $aaptPath dump @args
    if ($LASTEXITCODE -ne 0) { throw 'APK resource inspection failed' }
    return ($output -join "`n")
}

$manifest = Read-ApkDump xmltree $apkPath --file AndroidManifest.xml
$resources = Read-ApkDump resources $apkPath
$launcher = [regex]::Match($resources, '(?m)^\s*resource (0x[0-9a-f]+) mipmap/bpa_launcher\s*$([\s\S]*?)(?=^\s*resource |\z)')
if (!$launcher.Success -or $manifest -notmatch ('android:icon\([^)]*\)=@' + $launcher.Groups[1].Value)) {
    throw 'Manifest does not select the dedicated Android launcher icon'
}
$entries = $launcher.Groups[2].Value
$adaptivePath = [regex]::Match($entries, '\(anydpi-v26\) \(file\) (\S+) type=XML')
if (!$adaptivePath.Success -or $entries -notmatch '\(xxxhdpi\) \(file\) \S+ type=PNG') {
    throw 'Adaptive launcher or pre-Android-8 fallback is missing'
}
$adaptive = Read-ApkDump xmltree $apkPath --file $adaptivePath.Groups[1].Value
$background = [regex]::Match($resources, 'resource (0x[0-9a-f]+) color/bpa_launcher_background\s+\(\) #ff102d36')
$foreground = [regex]::Match($resources, 'resource (0x[0-9a-f]+) drawable/bpa_launcher_foreground\s+\(xxxhdpi\) \(file\) \S+ type=PNG')
if (!$background.Success -or !$foreground.Success -or
    $adaptive -notmatch '(?m)^\s+E: adaptive-icon\b' -or
    $adaptive -notmatch ('E: background[^\n]*\n\s+A: (?:http://schemas\.android\.com/apk/res/)?android:drawable\([^)]*\)=@' + $background.Groups[1].Value) -or
    $adaptive -notmatch ('E: foreground[^\n]*\n\s+A: (?:http://schemas\.android\.com/apk/res/)?android:drawable\([^)]*\)=@' + $foreground.Groups[1].Value)) {
    throw 'App launcher adaptive background or wordmark foreground is invalid'
}
'Packaged launcher uses the adaptive EVOTEC wordmark and a pre-Android-8 bitmap.'

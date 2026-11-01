# Public endpoints only; never changes DNS, routing, proxy, VPN, or TLS settings.
# Run on the affected factory connection while the intermittent failure occurs.
$ErrorActionPreference = 'Continue'
$networkOutputDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) 'output\network-check'
New-Item -ItemType Directory -Path $networkOutputDirectory -Force | Out-Null
$networkLogPath = Join-Path $networkOutputDirectory ("factory-network-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt')
function Write-NetworkLog([string]$Message) {
  Write-Host $Message
  Add-Content -LiteralPath $networkLogPath -Value $Message -Encoding UTF8
}
function Invoke-PublicProbe([string]$Label, [string[]]$ProbeArguments) {
  Write-NetworkLog $Label
  $probeOutput = & curl.exe -sS -I --connect-timeout 7 --max-time 12 --write-out 'status=%{http_code} remote=%{remote_ip} dns=%{time_namelookup} connect=%{time_connect} tls=%{time_appconnect} total=%{time_total}\n' @ProbeArguments 2>&1
  $probeExit = $LASTEXITCODE
  # Keep status/diagnostic headers only; never store cookies or NEL tokens.
  $probeOutput | ForEach-Object {
    $probeLine = "$_"
    if ($probeLine -match '^(HTTP/|[Cc][Ff]-[Rr][Aa][Yy]:|[Ll]ocation:|status=|curl:)') { Write-NetworkLog $probeLine }
  }
  Write-NetworkLog "curl exit: $probeExit"
}
Write-Host 'BPA factory network comparison. No settings are modified.'
Write-Host 'Keep using the SAME factory connection for both rounds.'
foreach ($networkPhase in @('VPN ON', 'VPN OFF')) {
  Read-Host "Set $networkPhase manually, then press Enter" | Out-Null
  Write-NetworkLog "PHASE: $networkPhase / UTC $([DateTime]::UtcNow.ToString('o'))"
  $browserResult = Read-Host 'Does the site open in your browser now? Enter yes/no and any browser error'
  Write-NetworkLog "User observation: $browserResult"
  $networkAdapters = Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up' | Select-Object -ExpandProperty Name
  Write-NetworkLog ("Active interfaces: " + ($networkAdapters -join ', '))
  $networkResolvers = @('system') + @(Get-DnsClientServerAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object InterfaceAlias -In $networkAdapters | ForEach-Object ServerAddresses) + @('1.1.1.1', '8.8.8.8')
  foreach ($networkResolver in ($networkResolvers | Select-Object -Unique)) {
    try {
      $dnsArgs = @{ Name = 'kavkanabadi.site'; Type = 'A'; DnsOnly = $true; QuickTimeout = $true; ErrorAction = 'Stop' }
      if ($networkResolver -ne 'system') { $dnsArgs.Server = $networkResolver }
      $networkAnswers = Resolve-DnsName @dnsArgs | Where-Object Type -eq 'A' | Select-Object -ExpandProperty IPAddress
      Write-NetworkLog ("DNS [$networkResolver]: " + ($networkAnswers -join ', '))
    } catch { Write-NetworkLog "DNS [$networkResolver] failed: $($_.Exception.Message)" }
  }
  Invoke-PublicProbe 'Domain / automatic IP selection' @('https://kavkanabadi.site/')
  Invoke-PublicProbe 'Domain / IPv4' @('-4', 'https://kavkanabadi.site/')
  # Current published domain IPs observed on 2026-09-06. --resolve keeps the
  # original HTTPS hostname and certificate checks; it does not modify DNS.
  foreach ($networkEdgeIp in @('172.67.163.235', '104.21.66.195')) {
    Invoke-PublicProbe "Domain / fixed current edge $networkEdgeIp" @('-4', '--resolve', "kavkanabadi.site:443:$networkEdgeIp", 'https://kavkanabadi.site/')
  }
  Invoke-PublicProbe 'Worker address / IPv4' @('-4', 'https://bpa-erp.ghaffaripaypal.workers.dev/')
  Invoke-PublicProbe 'Domain / IPv6' @('-6', 'https://kavkanabadi.site/')
  Write-NetworkLog "END PHASE: $networkPhase"
}
Write-Host 'Finished. Restore your normal VPN state to reconnect Codex if needed.'
Write-Host "Send this file: $networkLogPath"
Read-Host 'Press Enter to close' | Out-Null

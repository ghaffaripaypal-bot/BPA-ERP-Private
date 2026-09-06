# Read-only: run on the affected connection. No DNS/proxy/firewall settings change.
$ErrorActionPreference = 'Continue'
Write-Output "BPA connectivity report - $([DateTime]::UtcNow.ToString('o'))"
foreach ($siteHost in @('kavkanabadi.site', 'bpa-erp.ghaffaripaypal.workers.dev')) {
  Write-Output "Host: $siteHost"
  foreach ($recordType in @('A', 'AAAA')) {
    try { Resolve-DnsName -Name $siteHost -Type $recordType -ErrorAction Stop | Select-Object Name, Type, IPAddress | Format-Table -AutoSize }
    catch { Write-Output "DNS $recordType failed: $($_.Exception.Message)" }
  }
  foreach ($familyFlag in @('-4', '-6')) {
    Write-Output "HTTPS $familyFlag (TLS verification enabled)"
    & curl.exe $familyFlag -sS -I --connect-timeout 8 --max-time 15 --write-out 'status=%{http_code} remote=%{remote_ip} connect=%{time_connect} tls=%{time_appconnect} total=%{time_total}\n' "https://$siteHost/"
    Write-Output "curl exit: $LASTEXITCODE"
  }
}
Write-Output 'Compare this report on affected and working networks; a failed IPv6 probe alone does not prove a site fault.'

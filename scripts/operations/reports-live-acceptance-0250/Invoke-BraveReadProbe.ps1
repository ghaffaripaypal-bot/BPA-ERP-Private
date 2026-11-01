param([Parameter(Mandatory=$true)][string]$ProbePath,[Parameter(Mandatory=$true)][string]$Prefix,[Parameter(Mandatory=$true)][string]$ResultPath,[string]$WindowId="w-11143820")
$ErrorActionPreference='Stop'
$address=agent-desktop find --app brave.exe --window-id $WindowId --role textfield --name 'Address and search bar' --exact --limit 1 | ConvertFrom-Json
if($address.data.matches[0].value -notmatch '^erp\.evotecmed\.com/'){throw 'ERP_NOT_ACTIVE_NO_SCRIPT_SENT'}
$prompt=agent-desktop find --app brave.exe --window-id $WindowId --role textfield --name 'Console prompt' --limit 1 | ConvertFrom-Json
if($prompt.data.matches.Count -ne 1){throw 'CONSOLE_PROMPT_NOT_UNIQUE'}
$executionPrefix=$Prefix+"_"+([guid]::NewGuid().ToString("N").Substring(0,8))
$script=(Get-Content -LiteralPath $ProbePath -Raw).Replace($Prefix+" ",$executionPrefix+" ")
[pscustomobject]@{prefix=$executionPrefix;probe=$ProbePath;at=[DateTime]::UtcNow.ToString('o');automaticReplay=$false} | ConvertTo-Json | Set-Content -LiteralPath ($ResultPath+'.attempt.json') -Encoding utf8NoBOM
$set=agent-desktop set-value "$($prompt.data.matches[0].ref_id)" "$script" | ConvertFrom-Json
if(-not $set.ok -or $set.data.disposition.delivery -ne 'delivered_verified'){throw 'PROBE_TEXT_NOT_VERIFIED_NO_EXECUTE'}
$key=agent-desktop press return --app brave.exe --window-id $WindowId | ConvertFrom-Json
if(-not $key.ok){throw 'PROBE_KEY_NOT_DELIVERED'}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$windowHandle=[int]$WindowId.Substring(2)
$line=$null
for($attempt=0;$attempt -lt 3;$attempt++){
 $root=[System.Windows.Automation.AutomationElement]::FromHandle([IntPtr]$windowHandle)
 $texts=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants,(New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Text)))
 $name=$texts | ForEach-Object {$_.Current.Name} | Where-Object {$_ -and $_.StartsWith($executionPrefix+' {')} | Select-Object -Last 1
 if($name){$line=[pscustomobject]@{name=$name};break}
}
if(-not $line){throw 'PROBE_RESULT_NOT_OBSERVED_DO_NOT_REPLAY_AUTOMATICALLY'}
$result=$line.name.Substring($executionPrefix.Length+1) | ConvertFrom-Json
$result | ConvertTo-Json -Depth 80 | Set-Content -LiteralPath $ResultPath -Encoding utf8NoBOM
Write-Output ($result | ConvertTo-Json -Depth 80 -Compress)

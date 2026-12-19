param(
  [string]$TaskName = "BluechipAutomationsStartup"
)

$ErrorActionPreference = "SilentlyContinue"

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false

$procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like "*apps*server*dist*index.js*" }
foreach ($p in $procs) {
  Stop-Process -Id $p.ProcessId -Force
}

Write-Host "Removed Task Scheduler job '$TaskName' and stopped background server." -ForegroundColor Yellow

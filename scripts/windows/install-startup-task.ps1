param(
  [string]$TaskName = "BluechipAutomationsStartup"
)

$ErrorActionPreference = "Stop"

$VbsPath = (Resolve-Path (Join-Path $PSScriptRoot "start-hidden.vbs")).Path

$Action = New-ScheduledTaskAction `
  -Execute "wscript.exe" `
  -Argument "`"$VbsPath`""

$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME

$Settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Seconds 0)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "Checks for Bluechip Automations updates, starts the local backend, and launches Chrome on Windows logon." `
  -Force | Out-Null

Write-Host "Installed Task Scheduler job '$TaskName' for user '$env:USERNAME'." -ForegroundColor Green
Write-Host "Trigger: At logon -> $VbsPath"
Write-Host "Running the startup flow once right now to verify..." -ForegroundColor Cyan

Start-ScheduledTask -TaskName $TaskName

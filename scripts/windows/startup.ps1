param(
  [string]$Branch = "main",
  [switch]$SkipUpdate,
  [Alias("NoBrowser")]
  [switch]$NoChrome,
  [ValidateSet("auto", "edge", "chrome")]
  [string]$Browser = "auto"
)

$ErrorActionPreference = "Continue"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$DataDir = Join-Path $RepoRoot "data"
$LogFile = Join-Path $DataDir "startup.log"
$ServerEntry = Join-Path $RepoRoot "apps\server\dist\index.js"
$ExtManifest = Join-Path $RepoRoot "apps\linkedin-extension\dist\manifest.json"
$ServerOutLog = Join-Path $DataDir "server.log"
$ServerErrLog = Join-Path $DataDir "server.err.log"

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

# Ensure Node, pnpm, and Git are discoverable inside Windows Task Scheduler's minimal environment.
$ExtraPaths = @(
  "$env:ProgramFiles\nodejs",
  "${env:ProgramFiles(x86)}\nodejs",
  "$env:APPDATA\npm",
  "$env:LOCALAPPDATA\pnpm",
  "$env:ProgramFiles\Git\cmd",
  "${env:ProgramFiles(x86)}\Git\cmd"
) | Where-Object { $_ -and (Test-Path $_) }

if ($ExtraPaths.Count -gt 0) {
  $env:Path = ($ExtraPaths -join ";") + ";" + $env:Path
}

function Write-Log([string]$Message) {
  if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 1048576)) {
    Move-Item -Force $LogFile "$LogFile.old"
  }
  $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
  Add-Content -Path $LogFile -Value "[$ts] $Message"
}

function Get-EnvValue([string]$Key, [string]$DefaultValue = "") {
  $envPath = Join-Path $RepoRoot ".env"
  if (Test-Path $envPath) {
    $pattern = "^\s*" + [regex]::Escape($Key) + "\s*=\s*(.+)$"
    $line = Get-Content $envPath | Where-Object { $_ -match $pattern } | Select-Object -First 1
    if ($line -match $pattern) {
      return $Matches[1].Trim().Trim('"').Trim("'")
    }
  }
  return $DefaultValue
}

function Get-ConfiguredPort {
  $raw = Get-EnvValue "PORT" "3000"
  if ($raw -match '^\d+$') {
    return [int]$raw
  }
  return 3000
}

function Find-BrowserPath([string[]]$Candidates) {
  return $Candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}

function Find-ExtensionProfile([string]$UserDataDir) {
  if (-not $UserDataDir -or -not (Test-Path $UserDataDir)) { return $null }
  $prefFiles = Get-ChildItem -Path $UserDataDir -Recurse -Depth 2 -Filter "*Preferences" -ErrorAction SilentlyContinue
  foreach ($f in $prefFiles) {
    if (Select-String -Path $f.FullName -SimpleMatch -Quiet "linkedin-extension" -ErrorAction SilentlyContinue) {
      return $f.Directory.Name
    }
  }
  return $null
}

function Test-BrowserHasExtension([string]$UserDataDir) {
  return $null -ne (Find-ExtensionProfile $UserDataDir)
}

function Resolve-TargetBrowser([string]$ConfiguredBrowser) {
  $choice = ($ConfiguredBrowser | ForEach-Object { $_.ToLowerInvariant() })
  if ($choice -eq "edge" -or $choice -eq "chrome") {
    return $choice
  }

  $edgeUserData = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"
  $chromeUserData = "$env:LOCALAPPDATA\Google\Chrome\User Data"
  if (Test-BrowserHasExtension $edgeUserData) { return "edge" }
  if (Test-BrowserHasExtension $chromeUserData) { return "chrome" }
  return "auto"
}

function Test-ServerHealthy([int]$Port) {
  try {
    $res = Invoke-RestMethod -Uri "http://localhost:$Port/health" -TimeoutSec 2 -ErrorAction Stop
    return ($res.status -eq "OK")
  } catch {
    return $false
  }
}

function Stop-RunningServer {
  try {
    $procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -like "*apps*server*dist*index.js*" }
    foreach ($p in $procs) {
      Write-Log "Stopping existing server process PID $($p.ProcessId) before update..."
      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    }
    if ($procs) { Start-Sleep -Seconds 2 }
  } catch {
    Write-Log "Warning checking running node processes: $($_.Exception.Message)"
  }
}

$BrowserDefinitions = @{
  chrome = @{
    DisplayName = "Google Chrome"
    ProcessName = "chrome"
    UserDataDir = "$env:LOCALAPPDATA\Google\Chrome\User Data"
    Candidates  = @(
      "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
      "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
      "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
    )
  }
  edge   = @{
    DisplayName = "Microsoft Edge"
    ProcessName = "msedge"
    UserDataDir = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"
    Candidates  = @(
      "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
      "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
      "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe"
    )
  }
}

Push-Location $RepoRoot
try {
  $Port = Get-ConfiguredPort
  Write-Log "=== Startup sequence begun (branch=$Branch, port=$Port) ==="

  $NeedsBuild = (-not (Test-Path $ServerEntry)) -or (-not (Test-Path $ExtManifest))

  if (-not $SkipUpdate) {
    $Fetched = $false
    for ($attempt = 1; $attempt -le 6; $attempt++) {
      git fetch origin $Branch --quiet 2>&1 | Out-Null
      if ($LASTEXITCODE -eq 0) {
        $Fetched = $true
        break
      }
      Write-Log "Network/git fetch not ready (attempt $attempt/6); waiting 5s..."
      Start-Sleep -Seconds 5
    }

    if ($Fetched) {
      $LocalSha = (git rev-parse HEAD 2>$null).Trim()
      $RemoteSha = (git rev-parse "origin/$Branch" 2>$null).Trim()

      if ($LocalSha -and $RemoteSha -and ($LocalSha -ne $RemoteSha)) {
        Write-Log "New release detected ($LocalSha -> $RemoteSha). Updating..."
        Stop-RunningServer

        $PullOut = git pull --ff-only origin $Branch 2>&1
        if ($LASTEXITCODE -ne 0) {
          Write-Log "ERROR: git pull failed; keeping current build. Details: $PullOut"
        } else {
          Write-Log "git pull succeeded. Running pnpm install & build..."
          $NeedsBuild = $true
        }
      } else {
        Write-Log "Repository is already up to date ($LocalSha)."
      }
    } else {
      Write-Log "Skipping update check (git fetch failed / offline)."
    }
  }

  if ($NeedsBuild) {
    Stop-RunningServer
    $InstallOut = pnpm install --frozen-lockfile 2>&1
    if ($LASTEXITCODE -ne 0) {
      Write-Log "Frozen lockfile install failed; retrying plain pnpm install..."
      $InstallOut = pnpm install 2>&1
    }
    if ($LASTEXITCODE -ne 0) {
      Write-Log "ERROR: pnpm install failed: $InstallOut"
    } else {
      $BuildOut = pnpm build 2>&1
      if ($LASTEXITCODE -ne 0) {
        Write-Log "ERROR: pnpm build failed (keeping any previous dist): $BuildOut"
      } else {
        Write-Log "pnpm install and pnpm build completed cleanly."
      }
    }
  }

  if (-not (Test-ServerHealthy $Port)) {
    if (Test-Path $ServerEntry) {
      $NodeExe = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
      if (-not $NodeExe) { $NodeExe = "node.exe" }
      Write-Log "Starting apps/server on port $Port using $NodeExe..."
      Start-Process -FilePath $NodeExe `
        -ArgumentList "`"$ServerEntry`"" `
        -WorkingDirectory $RepoRoot `
        -WindowStyle Hidden `
        -RedirectStandardOutput $ServerOutLog `
        -RedirectStandardError $ServerErrLog | Out-Null

      for ($i = 1; $i -le 40; $i++) {
        if (Test-ServerHealthy $Port) {
          Write-Log "Server is healthy on port $Port."
          break
        }
        Start-Sleep -Milliseconds 500
      }

      if (-not (Test-ServerHealthy $Port)) {
        Write-Log "WARNING: Server did not report healthy within 20s. Check data/server.err.log."
      }
    } else {
      Write-Log "ERROR: $ServerEntry not found; cannot start backend."
    }
  } else {
    Write-Log "Server is already healthy on port $Port."
  }

  if (-not $NoChrome) {
    $ConfiguredBrowser = if ($Browser -ne "auto") { $Browser } else { Get-EnvValue "STARTUP_BROWSER" "auto" }
    $Target = Resolve-TargetBrowser $ConfiguredBrowser
    $Order = switch ($Target) {
      "edge"   { @("edge") }
      "chrome" { @("chrome") }
      default  { @("chrome", "edge") }
    }

    $RunningSpec = $Order | Where-Object {
      Get-Process -Name $BrowserDefinitions[$_].ProcessName -ErrorAction SilentlyContinue |
        Where-Object { $_.MainWindowHandle -ne 0 }
    } | Select-Object -First 1

    if ($RunningSpec) {
      Write-Log "$($BrowserDefinitions[$RunningSpec].DisplayName) is already running."
    } else {
      $Launched = $false
      $ConfiguredProfile = Get-EnvValue "STARTUP_BROWSER_PROFILE" ""
      foreach ($key in $Order) {
        $spec = $BrowserDefinitions[$key]
        $exe = Find-BrowserPath $spec.Candidates
        if ($exe) {
          $ProfileDir = if ($ConfiguredProfile) { $ConfiguredProfile } else { Find-ExtensionProfile $spec.UserDataDir }
          if ($ProfileDir) {
            Write-Log "Launching $($spec.DisplayName) ($exe, profile=$ProfileDir)..."
            Start-Process -FilePath $exe -ArgumentList @("--profile-directory=`"$ProfileDir`"") | Out-Null
          } else {
            Write-Log "Launching $($spec.DisplayName) ($exe)..."
            Start-Process -FilePath $exe | Out-Null
          }
          $Launched = $true
          break
        }
      }
      if (-not $Launched) {
        Write-Log "WARNING: Target browser executable not found in standard paths ($($Order -join ', '))."
      }
    }
  }

  Write-Log "=== Startup sequence complete ==="
} finally {
  Pop-Location
}

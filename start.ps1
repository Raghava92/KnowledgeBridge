<#
.SYNOPSIS
  Starts KnowledgeBridge on Windows with one command.

.DESCRIPTION
  .\start.ps1          Everything in Docker (database, search, backend, HTTPS web app) at https://localhost.
                       The first run writes deploy\docker\.env with new random secrets.
  .\start.ps1 -Dev     Development: starts PostgreSQL and GBrain in WSL, then the backend and the web app in their own
                       windows, at http://localhost:5173. Needs the one-time setup in docs\SETUP.md, Steps 15 to 20.
  .\start.ps1 -Check   Only reports what is installed, what is missing and how to fix it. Changes nothing.
  .\start.ps1 -Stop    Stops the Docker containers (data is kept).
  When something is missing, the script says what it is, how to install or fix it, and which Setup Guide step covers it.
  Secrets are never printed: they stay in deploy\docker\.env or backend\config\local.properties.
#>
[CmdletBinding()]
param(
  [switch]$Dev,
  [switch]$Check,
  [switch]$Stop,
  [string]$Distro = 'Ubuntu-26.04'
)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
$Compose = @('compose', '-f', "$Root\deploy\docker\compose.yml", '--env-file', "$Root\deploy\docker\.env")
$DistroChosen = $PSBoundParameters.ContainsKey('Distro')
$DockerDesktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'

# --- Messages ---------------------------------------------------------------------------------------------------------

# Stops with a plain explanation: what is wrong, numbered steps to fix it, and the Setup Guide step that covers it.
function Stop-WithHelp([string]$Problem, [string[]]$Steps, [string]$GuideStep) {
  Write-Host ''
  Write-Host "KnowledgeBridge cannot start yet: $Problem" -ForegroundColor Yellow
  Write-Host 'What to do:'
  $number = 1
  foreach ($step in $Steps) {
    Write-Host ('  {0}. {1}' -f $number, $step)
    $number++
  }
  Write-Host "Setup Guide: docs\SETUP.md, $GuideStep (also the Setup Guide PDF behind the Documentation icon on the home page)."
  Write-Host 'Then run this command again. .\start.ps1 -Check lists everything that is still missing.'
  exit 2
}

# --- Tools and versions -----------------------------------------------------------------------------------------------

# A tool installed after this terminal was opened is not on its PATH yet. Reading the saved PATH (and JAVA_HOME) finds it
# without closing the terminal.
function Update-PathFromSystem {
  $saved = @([Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'))
  $env:Path = (@($saved + $env:Path) | Where-Object { $_ }) -join ';'
  if (-not $env:JAVA_HOME) {
    $javaHome = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'Machine')
    if (-not $javaHome) { $javaHome = [Environment]::GetEnvironmentVariable('JAVA_HOME', 'User') }
    if ($javaHome) { $env:JAVA_HOME = $javaHome }
  }
}

function Test-Tool([string]$Name) {
  return [bool](Get-Command $Name -ErrorAction SilentlyContinue)
}

# Runs a native command and returns its exit code and text (error output included) without stopping the script:
# Windows PowerShell 5.1 would otherwise turn a native command's error text into a terminating error.
function Invoke-Quiet([string]$Command, [string[]]$Arguments) {
  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $text = & $Command @Arguments 2>&1 | ForEach-Object { "$_" }
    return @{ Code = $LASTEXITCODE; Text = (($text -join "`n") -replace "`0", '').Trim() }
  } catch {
    return @{ Code = 1; Text = "$_" }
  } finally {
    $ErrorActionPreference = $previous
  }
}

function Test-Docker([string[]]$Arguments) {
  return (Invoke-Quiet 'docker' $Arguments).Code -eq 0
}

# The Java major version on PATH (8 for "1.8.0"), or 0 when it cannot be read.
function Get-JavaMajor {
  $text = (Invoke-Quiet 'java' @('-version')).Text
  if ($text -match 'version "(\d+)(?:\.(\d+))?') {
    if ($Matches[1] -eq '1' -and $Matches[2]) { return [int]$Matches[2] }
    return [int]$Matches[1]
  }
  return 0
}

# The Node.js version on PATH, or $null. The web app supports 22.22.2+, 24.15+ and 26 or newer.
function Get-NodeVersion {
  $text = (Invoke-Quiet 'node' @('--version')).Text
  if ($text -match 'v(\d+\.\d+\.\d+)') { return [version]$Matches[1] }
  return $null
}

function Test-NodeSupported([version]$Version) {
  if (-not $Version) { return $false }
  if ($Version.Major -ge 26) { return $true }
  if ($Version.Major -eq 24) { return $Version -ge [version]'24.15.0' }
  if ($Version.Major -eq 22) { return $Version -ge [version]'22.22.2' }
  return $false
}

function Test-Port([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $wait = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    return $wait.AsyncWaitHandle.WaitOne(400) -and $client.Connected
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

# --- WSL --------------------------------------------------------------------------------------------------------------

function Invoke-Wsl([string[]]$Arguments) {
  $env:WSL_UTF8 = '1'
  return Invoke-Quiet 'wsl' $Arguments
}

# Installed Linux distributions, without Docker Desktop's own.
function Get-WslDistros {
  $result = Invoke-Wsl @('--list', '--quiet')
  if ($result.Code -ne 0) { return @() }
  return @($result.Text -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -notlike 'docker-desktop*' })
}

# The project folder as WSL sees it, for example /mnt/c/Projects/KnowledgeBridge.
function Get-WslPath([string]$Path) {
  if ($Path -match '^([A-Za-z]):\\(.*)$') { return '/mnt/' + $Matches[1].ToLower() + '/' + ($Matches[2] -replace '\\', '/') }
  return $Path
}

function Assert-WslReady {
  if (-not (Test-Tool 'wsl')) {
    Stop-WithHelp 'WSL (Windows Subsystem for Linux) is not installed.' @(
      'Open PowerShell as administrator (right-click Terminal, then Run as administrator).',
      'Run: wsl --install --no-distribution',
      'Restart Windows.'
    ) 'Prerequisites by operating system (Windows, steps 2 and 3)'
  }
  if ((Invoke-Wsl @('--status')).Code -ne 0) {
    Stop-WithHelp ('WSL is installed but not ready. Usually Windows has not been restarted since WSL was installed, ' +
      'or WSL needs an update.') @(
      'Restart Windows if you installed WSL recently.',
      'Otherwise open PowerShell as administrator and run: wsl --update',
      ('If it still fails: turn on virtualization in the computer''s firmware settings (BIOS or UEFI) and ' +
        '"Virtual Machine Platform" under Start > "Turn Windows features on or off", then restart Windows.')
    ) 'Prerequisites by operating system (Windows) and Step 26'
  }
}

# Picks the Linux distribution for development and checks that it is ready: installed, set up, running systemd, with
# PostgreSQL and the GBrain service.
function Assert-WslDistro {
  Assert-WslReady
  $installed = Get-WslDistros
  if ($installed -notcontains $Distro) {
    if (-not $DistroChosen -and $installed.Count -eq 1) {
      $script:Distro = $installed[0]
      Write-Host "Using the WSL distribution $Distro (add -Distro <name> to choose another)."
    } else {
      $found = if ($installed.Count) { ' Installed now: ' + ($installed -join ', ') + '.' } else { '' }
      Stop-WithHelp "the Linux distribution '$Distro' is not installed in WSL.$found" @(
        'Open PowerShell as administrator.',
        'Run: wsl --install -d Ubuntu-26.04   (Debian also works: wsl --install -d Debian; every choice: wsl --list --online)',
        'Restart Windows if asked. The distribution then opens: create its Linux user name and password (separate from Windows).',
        ('With another distribution, start with .\start.ps1 -Dev -Distro <name> and set KB_GROUPS_DISTRO to that name ' +
          'in backend\config\local.properties.')
      ) 'Step 16'
    }
  }
  $init = Invoke-Wsl @('-d', $Distro, '--', 'ps', '-p', '1', '-o', 'comm=')
  if ($init.Code -ne 0) {
    Stop-WithHelp "the WSL distribution $Distro does not start." @(
      "Open $Distro from Start once and finish its setup (Linux user name and password).",
      'If it reports an error, open PowerShell as administrator, run wsl --update, then restart Windows.'
    ) 'Step 16'
  }
  if ($init.Text -ne 'systemd') {
    Stop-WithHelp "systemd is off in $Distro, and the search service (GBrain) needs it." @(
      "Open $Distro from Start.",
      "Run: printf '[boot]\nsystemd=true\n' | sudo tee /etc/wsl.conf",
      'In PowerShell run: wsl --shutdown',
      "Open $Distro again."
    ) 'Step 16'
  }
  $project = Get-WslPath $Root
  if ((Invoke-Wsl @('-d', $Distro, '--', 'bash', '-lc', 'command -v psql')).Code -ne 0) {
    Stop-WithHelp "PostgreSQL is not installed in $Distro." @(
      "Open $Distro from Start.",
      'Run: sudo apt update && sudo apt install -y postgresql git curl unzip openssl && sudo systemctl enable --now postgresql',
      "Create the database: cd '$project', then bash backend/config/create-db.sh as Step 17 shows."
    ) 'Step 17'
  }
  if ((Invoke-Wsl @('-d', $Distro, '--', 'bash', '-lc', 'systemctl --user cat gbrain-kb')).Code -ne 0) {
    Stop-WithHelp "the search service (GBrain) is not set up in $Distro." @(
      "Open $Distro from Start and run: cd '$project'",
      'Install Bun as Step 18 shows (https://bun.sh), then open a new Linux window.',
      'Run: bash backend/scripts/setup-gbrain.sh   (it ends with "Done.")'
    ) 'Step 18'
  }
}

# --- Checks -----------------------------------------------------------------------------------------------------------

function Assert-DevelopmentTools {
  if (-not (Test-Tool 'java')) {
    Stop-WithHelp 'Java 21 (JDK) is not installed, or this terminal cannot find it.' @(
      'Run: winget install --id EclipseAdoptium.Temurin.21.JDK -e',
      'If it is already installed, close this terminal and open a new one.'
    ) 'Step 15'
  }
  $java = Get-JavaMajor
  if ($java -lt 21) {
    Stop-WithHelp "Java $java is found first on PATH; KnowledgeBridge needs Java 21 or newer." @(
      'Run: winget install --id EclipseAdoptium.Temurin.21.JDK -e',
      ('Uninstall the older Java, or move Java 21 to the top of Path ' +
        '(Start > "Edit the system environment variables" > Environment Variables > Path).'),
      'Close this terminal and open a new one.'
    ) 'Step 15'
  }
  if (-not (Test-Tool 'mvn')) {
    Stop-WithHelp 'Maven is not installed, or its folder is not on PATH.' @(
      'Download the "Binary zip archive" from https://maven.apache.org/download.cgi.',
      'Extract it to C:\DevTools, so that C:\DevTools\apache-maven-<version>\bin exists.',
      'Add that bin folder to Path: Start > "Edit the system environment variables" > Environment Variables > Path > Edit > New.',
      'Close this terminal and open a new one.'
    ) 'Step 15'
  }
  if (-not (Test-Tool 'node') -or -not (Test-Tool 'npm')) {
    Stop-WithHelp 'Node.js (with npm) is not installed, or this terminal cannot find it.' @(
      'Run: winget install --id OpenJS.NodeJS.LTS -e',
      'Close this terminal and open a new one.'
    ) 'Step 15'
  }
  $node = Get-NodeVersion
  if (-not (Test-NodeSupported $node)) {
    Stop-WithHelp "Node.js $node is not supported; the web app needs 22.22.2 or newer (22, 24.15+ or 26+)." @(
      'Run: winget upgrade --id OpenJS.NodeJS.LTS -e   (winget install, if it was installed another way)',
      'Close this terminal and open a new one.'
    ) 'Step 15'
  }
  if (-not (Test-Path "$Root\backend\config\local.properties")) {
    Stop-WithHelp 'the development settings file backend\config\local.properties does not exist.' @(
      'Run: Copy-Item backend\config\local.properties.example backend\config\local.properties',
      'Run: notepad backend\config\local.properties',
      'Fill in DB_PASSWORD, GBRAIN_TOKEN, GBRAIN_TOKEN_KB_ENG, KB_SECRET_KEY, KB_GROUPS_SCRIPT and KB_GROUPS_DISTRO as Step 19 explains.'
    ) 'Step 19'
  }
}

# Docker Desktop must be installed and its engine running. When it is installed but closed, it is started and awaited.
function Assert-DockerRunning {
  if ((Test-Tool 'docker') -and (Test-Docker @('info'))) { return }
  Assert-WslReady
  if (-not (Test-Tool 'docker') -and -not (Test-Path $DockerDesktop)) {
    Stop-WithHelp 'Docker Desktop is not installed.' @(
      'Run: winget install --id Docker.DockerDesktop -e',
      'Start Docker Desktop from Start, accept its terms and wait until it says "Engine running".',
      'Close this terminal and open a new one.'
    ) 'Step 5'
  }
  if (Test-Path $DockerDesktop) {
    Write-Host 'Docker Desktop is not running. Starting it (this can take a minute or two)...'
    Start-Process $DockerDesktop | Out-Null
    $deadline = (Get-Date).AddMinutes(3)
    while ((Get-Date) -lt $deadline) {
      Start-Sleep -Seconds 5
      Update-PathFromSystem
      if ((Test-Tool 'docker') -and (Test-Docker @('info'))) {
        Write-Host 'Docker engine running.'
        return
      }
    }
  }
  if (-not (Test-Tool 'docker')) {
    Stop-WithHelp 'Docker Desktop is installed, but this terminal cannot find the docker command.' @(
      'Close this terminal and open a new one.',
      'If that does not help, sign out of Windows and in again.'
    ) 'Step 5'
  }
  Stop-WithHelp 'Docker Desktop did not report "Engine running".' @(
    'Open Docker Desktop and read its message. Accept its terms if it asks.',
    'If it reports a WSL problem: open PowerShell as administrator, run wsl --update, then restart Windows.',
    'Wait until Docker Desktop says "Engine running".'
  ) 'Step 5 and Step 26 (Docker Not Running)'
}

function Show-Row([string]$State, [string]$Name, [string]$For) {
  Write-Host ('  {0,-9} {1,-24} {2}' -f $State, $Name, $For)
}

function Show-Tools {
  Update-PathFromSystem
  $todo = New-Object System.Collections.Generic.List[string]
  Write-Host 'Docker start (default):'
  if (Test-Tool 'git') { Show-Row 'found' 'git' 'getting and updating the code' }
  else { Show-Row 'missing' 'git' 'getting and updating the code'; $todo.Add('Git: winget install --id Git.Git -e (Step 3)') }
  if (-not (Test-Tool 'wsl')) {
    Show-Row 'missing' 'WSL 3+' 'needed by Docker Desktop'
    $todo.Add('WSL: wsl --install --no-distribution as administrator, then restart Windows (Prerequisites, Windows)')
  } elseif ((Invoke-Wsl @('--status')).Code -eq 0) {
    Show-Row 'found' 'WSL 3+' 'needed by Docker Desktop'
  } else {
    Show-Row 'not ready' 'WSL 3+' 'restart Windows, or run wsl --update as administrator'
    $todo.Add('WSL: restart Windows, or run wsl --update as administrator (Prerequisites, Windows)')
  }
  if (Test-Tool 'docker') {
    Show-Row 'found' 'docker' 'containers'
    if (Test-Docker @('info')) { Show-Row 'running' 'Docker engine' '' }
    else { Show-Row 'stopped' 'Docker engine' 'start Docker Desktop (.\start.ps1 starts it too)' }
  } elseif (Test-Path $DockerDesktop) {
    Show-Row 'found' 'Docker Desktop' 'open a new terminal so that the docker command is found'
  } else {
    Show-Row 'missing' 'docker' 'containers'
    $todo.Add('Docker Desktop: winget install --id Docker.DockerDesktop -e, then start it once (Step 5)')
  }
  Write-Host ''
  Write-Host 'Development (.\start.ps1 -Dev):'
  $javaFix = 'Java 21: winget install --id EclipseAdoptium.Temurin.21.JDK -e (Step 15)'
  if (Test-Tool 'java') {
    $java = Get-JavaMajor
    if ($java -ge 21) { Show-Row 'found' "java $java" 'backend' }
    else { Show-Row 'too old' "java $java" 'needs 21 or newer'; $todo.Add($javaFix) }
  } else { Show-Row 'missing' 'java' 'backend'; $todo.Add($javaFix) }
  if (Test-Tool 'mvn') { Show-Row 'found' 'mvn' 'backend build' }
  else {
    Show-Row 'missing' 'mvn' 'backend build'
    $todo.Add('Maven: download, extract to C:\DevTools, add its bin folder to Path (Step 15)')
  }
  $node = if (Test-Tool 'node') { Get-NodeVersion } else { $null }
  if (Test-NodeSupported $node) { Show-Row 'found' "node $node" 'web app' }
  elseif ($node) {
    Show-Row 'too old' "node $node" 'needs 22.22.2 or newer'
    $todo.Add('Node.js: winget upgrade --id OpenJS.NodeJS.LTS -e (Step 15)')
  }
  else { Show-Row 'missing' 'node' 'web app'; $todo.Add('Node.js: winget install --id OpenJS.NodeJS.LTS -e (Step 15)') }
  if (Test-Tool 'npm') { Show-Row 'found' 'npm' 'web app packages' } else { Show-Row 'missing' 'npm' 'comes with Node.js' }
  $distros = if (Test-Tool 'wsl') { Get-WslDistros } else { @() }
  $name = if ($distros -contains $Distro) { $Distro } elseif (-not $DistroChosen -and $distros.Count -eq 1) { $distros[0] } else { '' }
  if ($name) {
    Show-Row 'found' "WSL $name" 'PostgreSQL and GBrain'
    if ((Invoke-Wsl @('-d', $name, '--', 'ps', '-p', '1', '-o', 'comm=')).Text -eq 'systemd') { Show-Row 'on' 'systemd' '' }
    else { Show-Row 'off' 'systemd' 'needed by GBrain'; $todo.Add("systemd in ${name}: Step 16") }
    if ((Invoke-Wsl @('-d', $name, '--', 'bash', '-lc', 'command -v psql')).Code -eq 0) { Show-Row 'found' 'PostgreSQL (WSL)' 'database' }
    else { Show-Row 'missing' 'PostgreSQL (WSL)' 'database'; $todo.Add("PostgreSQL in ${name}: Step 17") }
    $gbrain = Invoke-Wsl @('-d', $name, '--', 'bash', '-lc', 'systemctl --user cat gbrain-kb')
    if ($gbrain.Code -eq 0) { Show-Row 'found' 'GBrain (WSL)' 'search' }
    else { Show-Row 'missing' 'GBrain (WSL)' 'search'; $todo.Add("GBrain in ${name}: Step 18") }
  } else {
    Show-Row 'missing' "WSL $Distro" 'PostgreSQL and GBrain'
    $todo.Add('A Linux distribution in WSL: wsl --install -d Ubuntu-26.04 (or Debian) as administrator, then restart (Step 16)')
  }
  if (Test-Path "$Root\backend\config\local.properties") { Show-Row 'found' 'local.properties' 'development settings' }
  else { Show-Row 'missing' 'local.properties' 'development settings'; $todo.Add('backend\config\local.properties (Step 19)') }
  Write-Host ''
  Write-Host 'Optional (recordings and local re-ranking in development):'
  if ((Test-Tool 'py') -or (Test-Tool 'python')) { Show-Row 'found' 'python' '' }
  else { Show-Row 'missing' 'python' 'Python 3.12 (Step 23)' }
  if (Test-Tool 'ffmpeg') { Show-Row 'found' 'ffmpeg' '' }
  else { Show-Row 'missing' 'ffmpeg' 'winget install --id Gyan.FFmpeg -e (Step 23)' }
  if (Test-Path "$Root\tools\media\.venv") { Show-Row 'found' 'tools\media\.venv' '' }
  else { Show-Row 'missing' 'tools\media\.venv' 'Python environment (Step 23)' }
  Write-Host ''
  if ($todo.Count) {
    Write-Host 'To do, in this order (steps in docs\SETUP.md, also the Setup Guide PDF on the home page):'
    $number = 1
    foreach ($item in $todo) { Write-Host ('  {0}. {1}' -f $number, $item); $number++ }
    Write-Host 'After installing a tool, open a new terminal. After installing WSL, restart Windows.'
  } else {
    Write-Host 'Everything needed is installed.'
  }
}

# --- Start ------------------------------------------------------------------------------------------------------------

function New-RandomValue([int]$Bytes, [switch]$Hex) {
  $buffer = New-Object byte[] $Bytes
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($buffer)
  if ($Hex) { return -join ($buffer | ForEach-Object { $_.ToString('x2') }) }
  return [Convert]::ToBase64String($buffer)
}

function Initialize-DockerSettings {
  $envFile = "$Root\deploy\docker\.env"
  if (Test-Path $envFile) { return }
  # The three required values start empty in the example; each gets a new random value.
  $fresh = @{}
  foreach ($name in 'DB_PASSWORD', 'KB_SETUP_TOKEN') { $fresh[$name] = New-RandomValue 24 -Hex }
  $fresh['KB_SECRET_KEY'] = New-RandomValue 32
  $lines = foreach ($line in Get-Content "$Root\deploy\docker\.env.example") {
    $name = $line.TrimEnd('=')
    if ($line.EndsWith('=') -and $fresh.ContainsKey($name)) { "$name=$($fresh[$name])" } else { $line }
  }
  # UTF-8 without a byte-order mark: Windows PowerShell 5.1 adds one with -Encoding utf8, and Docker Compose would then
  # misread the first line of the file.
  [IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object Text.UTF8Encoding $false))
  Write-Host 'Created deploy\docker\.env with new random values (kept on this computer, ignored by Git).'
}

function Start-Docker {
  Update-PathFromSystem
  Assert-DockerRunning
  if (-not (Test-Docker @('compose', 'version'))) {
    Stop-WithHelp 'Docker Compose v2 is missing.' @(
      'Update Docker Desktop: open it, then Settings > Software updates, or run: winget upgrade --id Docker.DockerDesktop -e'
    ) 'Step 5'
  }
  Initialize-DockerSettings
  Write-Host 'Building and starting the four containers (the first time takes several minutes)...'
  & docker @Compose up -d --build --wait --wait-timeout 900
  if ($LASTEXITCODE -ne 0) {
    Stop-WithHelp 'the containers did not become healthy.' @(
      'See which one failed: docker compose -f deploy\docker\compose.yml ps',
      'Read its log: docker compose -f deploy\docker\compose.yml logs --tail 50 <name>',
      'If ports 80 or 443 are taken by another program, stop that program first.'
    ) 'Step 26 (Unhealthy Containers)'
  }
  Write-Host ''
  Write-Host 'KnowledgeBridge is running at https://localhost'
  Write-Host 'First visit: choose "Create the first administrator" and enter KB_SETUP_TOKEN from deploy\docker\.env.'
  Start-Process 'https://localhost'
}

function Start-InWindow([string]$Title, [string]$Folder, [string]$Command) {
  $shell = if (Test-Tool 'pwsh') { 'pwsh' } else { 'powershell' }
  $script = "`$Host.UI.RawUI.WindowTitle = '$Title'; Set-Location -LiteralPath '$Folder'; $Command"
  Start-Process $shell -ArgumentList @('-NoExit', '-NoProfile', '-Command', $script) | Out-Null
}

function Start-Development {
  Update-PathFromSystem
  Assert-DevelopmentTools
  Assert-WslDistro
  Write-Host "Starting PostgreSQL and GBrain in WSL ($Distro)..."
  $services = 'sudo -n systemctl start postgresql 2>/dev/null; systemctl --user start gbrain-kb'
  $started = Invoke-Wsl @('-d', $Distro, '--', 'bash', '-lc', $services)
  if ($started.Code -ne 0) {
    Stop-WithHelp "GBrain did not start in $Distro." @(
      "Open $Distro from Start and run: systemctl --user status gbrain-kb",
      'If it keeps restarting, see Step 26 (GBrain Restart Loop).'
    ) 'Step 18 and Step 26'
  }
  if (-not (Test-Path "$Root\tools\media\.venv")) {
    Write-Host 'Note: recordings and local re-ranking stay off until the Python environment exists (Step 23, optional).'
  }
  if (Test-Port 8080) {
    Write-Host 'Backend already running on port 8080.'
  } else {
    Start-InWindow 'KnowledgeBridge backend' "$Root\backend" 'mvn spring-boot:run "-Dspring-boot.run.profiles=dev"'
    Write-Host 'Backend starting in its own window. If it stops, that window shows why (Step 26 lists the usual causes).'
  }
  if (Test-Port 5173) {
    Write-Host 'Web app already running on port 5173.'
  } else {
    $web = "$Root\frontend"
    if (-not (Test-Path "$web\.env.spring")) { Copy-Item "$web\.env.spring.example" "$web\.env.spring" }
    $install = if (Test-Path "$web\node_modules") { '' } else { 'npm ci; ' }
    Start-InWindow 'KnowledgeBridge web app' $web "${install}npm run dev -- --mode spring"
    Write-Host 'Web app starting in its own window.'
  }
  Write-Host "Keep one $Distro (WSL) window open while you work: search and the database run inside WSL."
  Write-Host 'Opening http://localhost:5173 (the backend needs about a minute the first time).'
  Start-Process 'http://localhost:5173'
}

if ($Check) {
  Show-Tools
} elseif ($Stop) {
  Update-PathFromSystem
  if (-not (Test-Tool 'docker')) {
    Stop-WithHelp 'the docker command is not available.' @('Start Docker Desktop, or open a new terminal.') 'Step 22'
  }
  & docker @Compose down
} elseif ($Dev) {
  Start-Development
} else {
  Start-Docker
}

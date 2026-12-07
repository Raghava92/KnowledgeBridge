<#
  One-time (re-runnable) installation of KnowledgeBridge on Windows. Run from an elevated PowerShell in the project root
  AFTER building:   mvn -f backend/pom.xml -DskipTests package     and     (in frontend)  npm ci; npm run build
  Prerequisites you provide: Java 21, caddy.exe (https://caddyserver.com/download), WinSW-x64.exe
  (https://github.com/winsw/winsw/releases), a filled backend\config\local.properties, WSL Ubuntu with gbrain-kb running.
  Nothing here deletes data; existing services are left alone.
#>
param(
  [string]$Source = (Get-Location).Path,
  [string]$Target = 'C:\KnowledgeBridge',
  [Parameter(Mandatory)][string]$CaddyExe,
  [Parameter(Mandatory)][string]$WinSwExe,
  [Parameter(Mandatory)][string]$SiteAddress,
  [string]$Distro = 'Ubuntu-26.04'
)
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run this from an elevated PowerShell.' }
$jar = Get-ChildItem "$Source\backend\target\knowledgebridge-backend-*.jar" | Where-Object { $_.Name -notlike '*.original' } | Select-Object -First 1
if (-not $jar) { throw 'Build the backend first (mvn package).' }
if (-not (Test-Path "$Source\frontend\dist\index.html")) { throw 'Build the frontend first (npm run build).' }
if (-not (Test-Path "$Source\backend\config\local.properties")) { throw 'backend\config\local.properties is missing.' }

foreach ($dir in 'backend\config', 'backend\scripts', 'backend\logs', 'caddy', 'frontend-dist', 'backups', 'service') { New-Item -ItemType Directory -Force -Path "$Target\$dir" | Out-Null }
Copy-Item $jar.FullName "$Target\backend\knowledgebridge-backend-0.1.0.jar" -Force
Copy-Item "$Source\backend\scripts\*" "$Target\backend\scripts\" -Force
Copy-Item "$Source\backend\config\local.properties" "$Target\backend\config\local.properties" -Force
Copy-Item "$Source\frontend\dist\*" "$Target\frontend-dist\" -Recurse -Force
Copy-Item $CaddyExe "$Target\caddy\caddy.exe" -Force
Copy-Item "$Source\deploy\windows\Caddyfile" "$Target\caddy\Caddyfile" -Force
Copy-Item "$Source\deploy\windows\Backup-KnowledgeBridge.ps1" "$Target\service\" -Force

# Only the owner and administrators may read the file that holds the secrets.
icacls "$Target\backend\config\local.properties" /inheritance:r /grant:r "Administrators:(R)" "SYSTEM:(R)" "${env:USERNAME}:(R)" | Out-Null

foreach ($name in 'knowledgebridge', 'knowledgebridge-caddy') {
  Copy-Item $WinSwExe "$Target\service\$name.exe" -Force
  $xml = Get-Content "$Source\deploy\windows\$name.xml" -Raw
  if ($name -eq 'knowledgebridge-caddy') { $xml = $xml -replace 'value="kb\.example\.com"', "value=`"$SiteAddress`"" }
  Set-Content "$Target\service\$name.xml" $xml -Encoding UTF8
}
Push-Location "$Target\service"
try {
  foreach ($name in 'knowledgebridge', 'knowledgebridge-caddy') { & ".\$name.exe" install }
  & .\knowledgebridge.exe start
  & .\knowledgebridge-caddy.exe start
} finally { Pop-Location }

# https (443) and the http->https redirect/ACME challenge (80); the backend itself stays on 127.0.0.1.
if (-not (Get-NetFirewallRule -DisplayName 'KnowledgeBridge https' -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName 'KnowledgeBridge https' -Direction Inbound -Protocol TCP -LocalPort 80, 443 -Action Allow | Out-Null
}

# Start the WSL distribution at boot so GBrain (a systemd user unit) comes up without anyone signing in.
$action = New-ScheduledTaskAction -Execute 'wsl.exe' -Argument "-d $Distro --exec /bin/true"
$trigger = New-ScheduledTaskTrigger -AtStartup
if (-not (Get-ScheduledTask -TaskName 'KnowledgeBridge WSL start' -ErrorAction SilentlyContinue)) {
  Register-ScheduledTask -TaskName 'KnowledgeBridge WSL start' -Action $action -Trigger $trigger -RunLevel Highest -User $env:USERNAME | Out-Null
}
Write-Output "Installed. Check https://$SiteAddress/actuator/health and read deploy\windows\README.md (WSL idle setting, backups, certificates)."

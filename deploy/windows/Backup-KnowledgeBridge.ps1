<#
  Daily database backup for KnowledgeBridge (PostgreSQL lives in WSL).
  Runs backend/scripts/backup.sh inside WSL, copies ONLY the database dump and its checksum manifest to a Windows
  folder and prunes old dumps. The secrets bundle that backup.sh also writes (it holds KB_SECRET_KEY) is deliberately
  NOT copied: keep it offline and apart from the dumps (see README.md).
  -GpgRecipient (or KB_BACKUP_GPG_RECIPIENT) is the backup custodian's OpenPGP key fingerprint, imported into the WSL
  user's keyring; dumps are then encrypted (.dump.gpg). -RequireEncryption refuses to back up without one.
  Prove each backup with backend/scripts/restore-drill.sh (deploy/BACKUPS.md).
#>
param(
  [string]$Distro = 'Ubuntu-26.04',
  [string]$ProjectDir = 'C:\KnowledgeBridge',
  [string]$Destination = 'C:\KnowledgeBridge\backups',
  [int]$KeepDays = 14,
  [string]$GpgRecipient = $env:KB_BACKUP_GPG_RECIPIENT,
  [switch]$RequireEncryption
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$linuxProject = (& wsl.exe -d $Distro --exec wslpath -a $ProjectDir).Trim()
$work = "/tmp/kb-backup-$(Get-Date -Format yyyyMMddHHmmss)"
$envArgs = @("KB_PROPS=$linuxProject/backend/config/local.properties", "KB_BACKUP_REQUIRE_ENCRYPTION=$($RequireEncryption.IsPresent.ToString().ToLower())")
if ($GpgRecipient) { $envArgs += "KB_BACKUP_GPG_RECIPIENT=$GpgRecipient" }
& wsl.exe -d $Distro --exec env @envArgs bash "$linuxProject/backend/scripts/backup.sh" $work
if ($LASTEXITCODE -ne 0) { throw "backup.sh failed with exit code $LASTEXITCODE" }
$winWork = (& wsl.exe -d $Distro --exec wslpath -w $work).Trim()
$dump = Get-ChildItem -Path $winWork -Filter 'knowledgebridge-*.dump*' | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $dump -or $dump.Length -eq 0) { throw 'No database dump was produced.' }
Copy-Item -Path $dump.FullName -Destination $Destination
Get-ChildItem -Path $winWork -Filter 'knowledgebridge-*.sha256' | Copy-Item -Destination $Destination
& wsl.exe -d $Distro --exec rm -rf $work
Get-ChildItem -Path $Destination -Filter 'knowledgebridge-*' | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$KeepDays) } | Remove-Item -Force
Write-Output ("Backup written: " + (Join-Path $Destination $dump.Name))

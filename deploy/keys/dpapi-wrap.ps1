<#
.SYNOPSIS
  Creates a new 32-byte KnowledgeBridge key and stores it protected by Windows DPAPI.
.DESCRIPTION
  Run once, as the Windows account the server runs under (or with -Scope LocalMachine for any account on this computer).
  The key is never printed. Afterwards set KB_SECRET_KEY_COMMAND to:
    powershell -NoProfile -File <path>\dpapi-unwrap.ps1 <OutFile>
  and remove KB_SECRET_KEY. To move an existing key instead of a new one, pass it on standard input.
#>
param(
  [Parameter(Mandatory = $true)][string]$OutFile,
  [ValidateSet('CurrentUser', 'LocalMachine')][string]$Scope = 'CurrentUser',
  [switch]$FromStdin
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
if ($FromStdin) {
  $key = [Convert]::FromBase64String(([Console]::In.ReadToEnd()).Trim())
} else {
  $key = New-Object byte[] 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($key)
  $rng.Dispose()
}
if ($key.Length -ne 32) { throw 'The key must be 32 bytes.' }
$entropy = [Text.Encoding]::UTF8.GetBytes('knowledgebridge-secret-key')
$protected = [System.Security.Cryptography.ProtectedData]::Protect($key, $entropy,
  [System.Security.Cryptography.DataProtectionScope]::$Scope)
[IO.File]::WriteAllBytes($OutFile, $protected)
[Array]::Clear($key, 0, $key.Length)
Write-Output "Protected key written to $OutFile ($Scope scope)."

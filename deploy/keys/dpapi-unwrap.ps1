<#
.SYNOPSIS
  Prints the KnowledgeBridge key stored by dpapi-wrap.ps1, as base64, for KB_SECRET_KEY_COMMAND.
.DESCRIPTION
  Works only for the Windows account (or computer, with LocalMachine scope) that protected the file. The server reads
  standard output once at startup and never logs it.
#>
param([Parameter(Mandatory = $true)][string]$InFile)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$entropy = [Text.Encoding]::UTF8.GetBytes('knowledgebridge-secret-key')
$bytes = [IO.File]::ReadAllBytes($InFile)
foreach ($scope in 'CurrentUser', 'LocalMachine') {
  try {
    $key = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy,
      [System.Security.Cryptography.DataProtectionScope]::$scope)
    [Console]::Out.Write([Convert]::ToBase64String($key))
    exit 0
  } catch [System.Security.Cryptography.CryptographicException] {
    continue
  }
}
exit 1

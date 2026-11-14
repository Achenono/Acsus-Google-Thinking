#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$SillyTavernPath,
    [string]$ConfigPath,
    [string]$RepositoryUrl,
    [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$arguments = @()
if ($SillyTavernPath) { $arguments += @('--host', $SillyTavernPath) }
if ($ConfigPath) { $arguments += @('--config', $ConfigPath) }
if ($RepositoryUrl) { $arguments += @('--repo', $RepositoryUrl) }
if ($DryRun) { $arguments += '--dry-run' }
& node (Join-Path $PSScriptRoot 'dist/install.mjs') @arguments
if ($LASTEXITCODE -ne 0) { throw "AGT 激活失败，退出码：$LASTEXITCODE" }

<#
.SYNOPSIS
  Compile le plugin et le copie dans le dossier Plugins de XrmToolBox.
.DESCRIPTION
  XrmToolBox garde la DLL ouverte : il doit être fermé. Le script ne le ferme jamais lui-même.
.PARAMETER Destination
  Dossier Plugins, pour une installation de XrmToolBox qui n'utilise pas %AppData%.
.PARAMETER SkipBuild
  Installe la DLL Release déjà compilée.
#>
param(
    [string]$Destination = (Join-Path $env:APPDATA 'MscrmTools\XrmToolBox\Plugins'),
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$project = Join-Path (Split-Path $PSScriptRoot) 'UserRolePrivilegeMapper'
$dll = Join-Path $project 'bin\Release\UserRolePrivilegeMapper.dll'

if (-not (Test-Path $Destination)) {
    throw "Dossier absent : $Destination. Lancer XrmToolBox une première fois, ou préciser -Destination."
}
if (Get-Process XrmToolBox -ErrorAction SilentlyContinue) { throw 'Fermer XrmToolBox, puis relancer ce script.' }

if (-not $SkipBuild) {
    dotnet build $project -c Release --nologo -v quiet
    if ($LASTEXITCODE) { throw "La compilation a échoué ($LASTEXITCODE)." }
}

Copy-Item $dll $Destination -Force
$installed = Get-Item (Join-Path $Destination 'UserRolePrivilegeMapper.dll')
Write-Host "Version $($installed.VersionInfo.FileVersion) installée : $($installed.FullName)"

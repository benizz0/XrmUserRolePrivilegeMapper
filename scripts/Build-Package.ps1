<#
.SYNOPSIS
  Produit le paquet NuGet du plugin dans UserRolePrivilegeMapper\bin\Package.
.DESCRIPTION
  Reprend la DLL Release déjà compilée. Ne publie rien : c'est le rôle du workflow de release.
#>
$ErrorActionPreference = 'Stop'
$project = Join-Path (Split-Path $PSScriptRoot) 'UserRolePrivilegeMapper'
$output = Join-Path $project 'bin\Package'
$nuspec = Join-Path $project 'obj\UserRolePrivilegeMapper.nuspec'

# Un seul paquet dans le dossier : celui de la version en cours.
if (Test-Path $output) { Remove-Item (Join-Path $output '*.nupkg') }

node (Join-Path $PSScriptRoot 'release.mjs') nuspec $nuspec
if ($LASTEXITCODE) { throw "La préparation du nuspec a échoué ($LASTEXITCODE)." }

dotnet pack $project -c Release --no-build --nologo -o $output -p:SkipWebBuild=true "-p:NuspecFile=$nuspec" "-p:NuspecBasePath=$project"
if ($LASTEXITCODE) { throw "La production du paquet NuGet a échoué ($LASTEXITCODE)." }

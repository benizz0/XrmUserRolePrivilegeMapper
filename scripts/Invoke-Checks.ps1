<#
.SYNOPSIS
  Lance en local les mêmes contrôles que la CI : types, tests, compilation du plugin, de la solution et du paquet NuGet.
.DESCRIPTION
  S'arrête au premier échec.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$web = Join-Path $root 'web'

function Invoke-Step([string]$Name, [scriptblock]$Action) {
    Write-Host "`n== $Name" -ForegroundColor Cyan
    $global:LASTEXITCODE = 0
    & $Action
    if ($LASTEXITCODE) { throw "$Name : échec ($LASTEXITCODE)." }
}

# Installe aussi les dépendances de l'interface si besoin, et la compile.
Invoke-Step 'Compilation du plugin' { dotnet build (Join-Path $root 'UserRolePrivilegeMapper.slnx') -c Release --nologo -v quiet }
Invoke-Step "Types de l'interface" { npm --prefix $web run typecheck }
Invoke-Step "Tests de l'interface" { npm --prefix $web test }
Invoke-Step 'Rapport Power BI (validateur de Microsoft)' { npm --prefix $web run check:powerbi }
Invoke-Step 'Tests du plugin' {
    dotnet test (Join-Path $root 'UserRolePrivilegeMapper.Tests') -c Release --no-build --nologo
}
Invoke-Step 'Solutions Dynamics' { & (Join-Path $PSScriptRoot 'Build-Solution.ps1') -All -SkipWebBuild }
Invoke-Step 'Paquet NuGet' { & (Join-Path $PSScriptRoot 'Build-Package.ps1') }
Write-Host "`nTout est bon." -ForegroundColor Green

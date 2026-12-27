<#
.SYNOPSIS
  Compile l'interface et produit les solutions Dynamics (non managée et managée) dans solution\bin.
.DESCRIPTION
  Un paquet par version de Dynamics visée, décrite dans solution\solution.config.json. Sans paramètre, toutes.
.PARAMETER Target
  Une ou plusieurs versions visées : 8.2, 9.1 ou 9.2.
.PARAMETER All
  Toutes les versions visées.
.PARAMETER SkipWebBuild
  Reprend web\dist\index.html tel quel.
.EXAMPLE
  .\scripts\Build-Solution.ps1 -Target 8.2
.EXAMPLE
  .\scripts\Build-Solution.ps1 -All
#>
[CmdletBinding(DefaultParameterSetName = 'All')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Target')][string[]]$Target,
    [Parameter(ParameterSetName = 'All')][switch]$All,
    [switch]$SkipWebBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$web = Join-Path $root 'web'

if (-not $SkipWebBuild) {
    Push-Location $web
    try {
        $installed = Get-Item 'node_modules\.package-lock.json' -ErrorAction SilentlyContinue
        if (-not $installed -or (Get-Item 'package-lock.json').LastWriteTime -gt $installed.LastWriteTime) {
            npm ci --no-audit --no-fund
            if ($LASTEXITCODE) { throw "npm ci a échoué ($LASTEXITCODE)." }
        }
        npm run build
        if ($LASTEXITCODE) { throw "npm run build a échoué ($LASTEXITCODE)." }
    }
    finally { Pop-Location }
}

# « powershell -File » transmet « 8.2,9.1 » en un seul texte.
$options = @($Target -split ',' | Where-Object { $_ } | ForEach-Object { '--target'; $_.Trim() })
node (Join-Path $PSScriptRoot 'build.mjs') @options
if ($LASTEXITCODE) { throw "La production des solutions a échoué ($LASTEXITCODE)." }

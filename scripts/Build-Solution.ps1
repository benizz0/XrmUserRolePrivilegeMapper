<#
.SYNOPSIS
  Compile l'interface et produit les solutions Dynamics (non managée et managée) dans solution\bin.
.PARAMETER SkipWebBuild
  Reprend web\dist\index.html tel quel.
#>
param([switch]$SkipWebBuild)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$web = Join-Path $root 'web'
$source = Join-Path $root 'solution\src'
$output = Join-Path $root 'solution\bin'
$bundle = Join-Path $web 'dist\index.html'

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

Add-Type -AssemblyName System.IO.Compression
$utf8 = New-Object System.Text.UTF8Encoding $false
$manifest = [IO.File]::ReadAllText((Join-Path $source 'solution.xml'))
$customizations = [IO.File]::ReadAllText((Join-Path $source 'customizations.xml'))
$version = ([xml]$manifest).ImportExportXml.SolutionManifest.Version
$resource = ([xml]$customizations).ImportExportXml.WebResources.WebResource.FileName.TrimStart('/')

New-Item -ItemType Directory -Force $output | Out-Null
foreach ($managed in $false, $true) {
    $entries = [ordered]@{
        '[Content_Types].xml' = [IO.File]::ReadAllBytes((Join-Path $source '[Content_Types].xml'))
        'solution.xml'        = $utf8.GetBytes($manifest.Replace('<Managed>0</Managed>', "<Managed>$([int]$managed)</Managed>"))
        'customizations.xml'  = $utf8.GetBytes($customizations)
        $resource             = [IO.File]::ReadAllBytes($bundle)
    }
    $suffix = if ($managed) { '_managed' } else { '' }
    $path = Join-Path $output "UserRolePrivilegeMapper_$($version.Replace('.', '_'))$suffix.zip"
    $stream = [IO.File]::Create($path)
    # Compress-Archive de Windows PowerShell écrit des « \ » dans les noms, que Dynamics refuse.
    $zip = New-Object IO.Compression.ZipArchive $stream, ([IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($name in $entries.Keys) {
            $target = $zip.CreateEntry($name).Open()
            try { $target.Write($entries[$name], 0, $entries[$name].Length) } finally { $target.Dispose() }
        }
    }
    finally { $zip.Dispose(); $stream.Dispose() }
    Get-Item $path
}

<#
.SYNOPSIS
  Change la version partout où elle est écrite : plugin, solution Dynamics et interface.
.PARAMETER Version
  Trois nombres, par exemple 1.2.0. Le plugin et la solution reçoivent 1.2.0.0.
#>
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot

function Edit-File([string]$Path, [string]$Pattern, [string]$Replacement, [int]$Expected) {
    $file = Join-Path $root $Path
    $bytes = [IO.File]::ReadAllBytes($file)
    $bom = $bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF
    $text = [IO.File]::ReadAllText($file)
    $found = [regex]::Matches($text, $Pattern).Count
    if ($found -ne $Expected) { throw "$Path : $found version(s) trouvée(s) au lieu de $Expected." }
    # Le BOM d'origine est gardé : le retirer ferait apparaître tout le fichier comme modifié.
    [IO.File]::WriteAllText($file, [regex]::Replace($text, $Pattern, $Replacement), (New-Object Text.UTF8Encoding $bom))
    Write-Host "$Path : $Version"
}

Edit-File 'UserRolePrivilegeMapper\Properties\AssemblyInfo.cs' `
    '(?m)^(\[assembly: Assembly(?:File)?Version\(")[\d.]+' "`${1}$Version.0" 2
Edit-File 'solution\solution.config.json' '(?m)^(  "version": ")[\d.]+' "`${1}$Version.0" 1
Edit-File 'web\package.json' '(?m)^(  "version": ")[\d.]+' "`${1}$Version" 1
# Les deux premières versions du fichier sont celles du projet ; les suivantes, celles des dépendances.
Edit-File 'web\package-lock.json' '(?s)\A(.*?"version": ")[\d.]+(".*?"version": ")[\d.]+' "`${1}$Version`${2}$Version" 1

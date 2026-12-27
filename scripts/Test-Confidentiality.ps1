<#
.SYNOPSIS
  Cherche dans les fichiers du dépôt des données d'un environnement réel ou des secrets.
.DESCRIPTION
  Filet de sécurité, pas une garantie : un nom de personne ou de client ne se reconnaît pas à sa forme.
  Regarde les fichiers suivis et ceux qui pourraient l'être, pas ceux que .gitignore écarte.
#>
$ErrorActionPreference = 'Stop'

$rules = [ordered]@{
    'URL Dynamics ou Dataverse'  = '[a-z0-9-]+\.(api\.)?crm[0-9]*\.dynamics\.com'
    'Nom d''organisation généré' = '\b(org|unq)[0-9a-f]{8,}\b'
    'Adresse e-mail'             = '[a-z0-9._%+-]+@(?!demo\.example\b)[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}\b'
    'Dossier personnel'          = '[a-z]:[\\/]+users[\\/]+(?!public\b)[a-z0-9._-]+'
    'Chaîne de connexion'        = '\b(password|pwd|client_?secret|authtype)\s*=\s*[^\s;"''<>$]+'
    'Clé privée'                 = '-----BEGIN [A-Z ]*PRIVATE KEY'
    'Jeton'                      = '\b(gh[pousr]_[a-z0-9]{20,}|github_pat_\w{20,}|eyJ[\w-]{20,}\.[\w-]{10,})'
}
# Attribut de métadonnées de la Web API, qui a la forme d'une adresse.
$allowed = '@OData\.Community\.Display\.V1\.FormattedValue'
$binary = '\.(png|ico|jpg|gif)$'

Push-Location (Split-Path $PSScriptRoot)
try {
    $files = git -c core.quotepath=off ls-files --cached --others --exclude-standard
    if ($LASTEXITCODE) { throw 'git ls-files a échoué.' }
    $found = foreach ($file in $files) {
        if ($file -match $binary -or -not (Test-Path -LiteralPath $file)) { continue }
        $number = 0
        foreach ($line in [IO.File]::ReadLines((Join-Path $PWD.ProviderPath $file))) {
            $number++
            foreach ($rule in $rules.GetEnumerator()) {
                if (($line -replace $allowed) -match $rule.Value) { "${file}:$number  $($rule.Key)" }
            }
        }
    }
}
finally { Pop-Location }

if ($found) {
    # La valeur trouvée n'est pas affichée : le journal d'une CI publique est public.
    $found | ForEach-Object { Write-Host $_ }
    throw "$(@($found).Count) ligne(s) à vérifier."
}
Write-Host "Aucune donnée confidentielle reconnue dans $(@($files).Count) fichiers."

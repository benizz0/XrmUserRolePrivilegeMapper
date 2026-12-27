# User Role Privilege Mapper

Montre en graphe qui accède à quelles entités Dataverse / Dynamics 365, et pourquoi.
La même interface tourne dans XrmToolBox et dans Dynamics (ressource web), en ligne comme on-premises.

> **État** : première version. Requêtes et calcul des accès vérifiés sur un environnement Dataverse de test.
> Restent à vérifier en conditions réelles : le plugin dans XrmToolBox, l'import de la solution, la sécurité hiérarchique.

## Fonctions

- **Graphe global** : utilisateurs, équipes, rôles et entités, regroupés par division. L'épaisseur du trait donne la
  portée du privilège (utilisateur, division, division et enfants, organisation).
- **Origine d'un accès** : choisir une personne ou une entité, puis une action. Tous les chemins s'affichent : rôle
  direct, rôle reçu par une équipe, sécurité hiérarchique. Le chemin qui l'emporte est mis en avant.
- **Privilèges divers** : droits sans table, comme l'export vers Excel ou la lecture de l'audit. Ceux choisis dans
  l'enquête s'affichent sous les entités, avec la même recherche d'origine.
- **Enquêtes** : listes d'inclusion et d'exclusion d'entités, d'utilisateurs, d'équipes, de divisions et de rôles.
- **Création assistée** : partir d'une app, d'un sitemap ou d'une solution. Depuis une app, l'outil lit aussi les
  formulaires, les vues et les dépendances Dynamics, et propose les entités liées avec la raison de chacune.
- **Export du graphe** : image PNG, PlantUML, Mermaid, Graphviz DOT ou GraphML. L'export suit les filtres et le
  regroupement affichés.

## Prérequis

| Pour | Il faut |
|---|---|
| Utiliser le plugin | XrmToolBox 1.2026.9.78 ou plus récent, runtime Microsoft Edge WebView2 |
| Utiliser la ressource web | Dynamics 365 / Dataverse 9.0 ou plus récent |
| Compiler l'interface | Node.js 20.19+ ou 22.12+ |
| Compiler le plugin | Visual Studio ou SDK .NET, avec prise en charge des fichiers `.slnx` |

## Compiler

Plugin (l'interface est compilée puis embarquée dans la DLL) :

```powershell
dotnet build UserRolePrivilegeMapper.slnx -c Release
```

Solution Dynamics, zips non managé et managé dans `solution\bin` :

```powershell
powershell -ExecutionPolicy Bypass -File solution\Build-Solution.ps1
```

Interface seule, sur un environnement fictif :

```powershell
npm --prefix web ci
npm --prefix web run dev
```

Tests :

```powershell
npm --prefix web test
```

## Installer

**XrmToolBox** : copier `UserRolePrivilegeMapper\bin\Release\UserRolePrivilegeMapper.dll` dans
`%AppData%\MscrmTools\XrmToolBox\Plugins`, puis redémarrer XrmToolBox.

**Dynamics** : importer un des zips, puis ouvrir
`<organisation>/WebResources/urpm_/accessmapper/index.html`, ou ajouter cette ressource web au sitemap d'une app.

L'outil lit avec les droits de la personne connectée. Pour un résultat complet, il faut pouvoir lire utilisateurs,
équipes, divisions, rôles et personnalisations dans toute l'organisation.

## Où vont les données

L'outil ne fait que lire Dataverse et n'envoie rien ailleurs. Une enquête est un fichier JSON, au même format partout :

- XrmToolBox : `Settings\UserRolePrivilegeMapper\Surveys`, un fichier par enquête ;
- Dynamics : stockage interne du navigateur ;
- export et import possibles dans les deux cas.

**Une enquête contient des noms, des logins et l'URL de l'environnement ; un graphe exporté contient des noms et les
droits de chacun.** Ne pas les publier ni les ajouter à ce dépôt.

## Organisation du dépôt

| Dossier | Rôle |
|---|---|
| `web/` | Interface et calcul des accès (TypeScript), compilés en un seul fichier HTML. |
| `UserRolePrivilegeMapper/` | Plugin XrmToolBox : affiche l'interface dans WebView2 et relaie vers `IOrganizationService`. |
| `solution/` | Sources et script de la solution Dynamics. |

Règles d'architecture et pièges connus : [AGENTS.md](AGENTS.md).

## Limites

- Partages d'enregistrements et sécurité au niveau des colonnes : non pris en compte.
- Mode d'accès Administratif : Dataverse retire les données métier sans publier la liste des tables. Les accès affichés
  sont alors trop larges ; la fiche de la personne le signale.
- Compte de support Microsoft : ramené à la lecture, mais Dataverse réduit aussi la portée de certaines lectures.
- Tables retirées de la sécurité hiérarchique : aucun attribut documenté ne les liste, elles sont traitées comme actives.
- Équipes liées à un groupe Entra ID : Dataverse n'y ajoute un membre qu'à sa connexion. Les autres n'apparaissent pas.
- Privilèges divers : Dataverse ne publie pas leur libellé. Les plus courants ont un nom français, les autres un nom tiré
  de leur nom technique, toujours affiché à côté.
- Interface en français seulement.

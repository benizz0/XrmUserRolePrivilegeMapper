# Consignes pour les agents de code

Outil qui montre qui accède à quelles entités Dataverse, et pourquoi. Voir [README.fr.md](README.fr.md) pour l'usage.

## Commandes

Depuis la racine :

```powershell
npm --prefix web ci                 # dépendances de l'interface
npm --prefix web run dev            # interface sur un environnement fictif
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run check:powerbi    # rapport Power BI soumis au validateur de Microsoft, réseau nécessaire
dotnet build UserRolePrivilegeMapper.slnx -c Release
dotnet test UserRolePrivilegeMapper.Tests
powershell -ExecutionPolicy Bypass -File scripts\Invoke-Checks.ps1    # tous les contrôles de la CI
powershell -ExecutionPolicy Bypass -File scripts\Build-Solution.ps1 -All   # zips Dynamics
powershell -ExecutionPolicy Bypass -File scripts\Build-Package.ps1         # paquet NuGet, après une compilation Release
```

`-p:SkipWebBuild=true` compile le C# sans refaire l'interface ; `web/dist/index.html` doit alors exister.

Avant de rendre un changement : `Invoke-Checks.ps1`. Si l'interface change, la regarder aussi avec `npm run dev`.

## Architecture

Une interface, deux hôtes. `web/src/gateway/detectHost.ts` choisit l'hôte au démarrage :

| Hôte | Accès aux données | Enquêtes |
|---|---|---|
| Dynamics (ressource web) | `webApiGateway.ts` : Web API et objet `Xrm` | `localStorage` |
| XrmToolBox | `webViewGateway.ts` : messages WebView2 vers `AccessMapperControl.cs`, puis `IOrganizationService` | fichiers JSON |
| Développement | `demoHost.ts` : données fictives, absent du bundle de production | `localStorage` |

- `web/src/core/` : règles de sécurité, enquêtes, graphe et sa disposition (`arrangement.ts`, `layout.ts`). Aucun appel
  réseau, aucune dépendance à l'hôte.
- `web/src/data/` : requêtes et analyse d'une app, d'un sitemap ou d'une solution.
- `web/src/ui/` : composants Preact et graphe Cytoscape.
- `web/src/labels/` : tous les textes, un fichier `label.<LCID>.ts` par langue. 1033 sert de modèle et de repli.
- `UserRolePrivilegeMapper/` : relais C#, testé par `UserRolePrivilegeMapper.Tests/`.

### Règles à respecter

- **Aucune règle métier en C#.** Tout calcul est dans `web/src/core`, sinon les deux hôtes divergent.
- **Dans XrmToolBox, Dataverse passe uniquement par `IOrganizationService`.** Pas d'appel HTTP, pas de jeton récupéré.
- **Les deux passerelles rendent exactement la même chose** : nom logique vers valeur brute, GUID en minuscules, lookup
  réduit à son identifiant. Le contrat est `web/src/gateway/types.ts`.
- Nouvelle méthode de passerelle : la déclarer dans `types.ts`, puis l'écrire dans `webApiGateway.ts`,
  `webViewGateway.ts`, `demoHost.ts` et `AccessMapperControl.Answer`.
- **Lecture seule.** L'outil n'écrit jamais dans Dataverse.
- Les filtres d'une enquête changent l'affichage, jamais le calcul. Un chemin masqué par un filtre est signalé.
- Masquer les équipes (`options.hideTeams`) passe par `SurveyScope.drawsTeam`. `SurveyScope.team` ignore l'option : une équipe
  choisie désigne toujours ses membres. Les équipes masquées comptent encore pour regrouper les personnes identiques.
- Entité et privilège divers sont deux `Securable` : le moteur ne connaît qu'une cible et une action (`Hold` pour un
  privilège divers). Pas de second calcul à côté.
- La disposition ne change que le dessin et les exports. Dans une colonne passent d'abord les groupes, puis l'ordre
  manuel, puis les liens entre entités, puis la place qui limite les croisements.
- Les options du graphe (`ui/GraphOptions.tsx`) sont tenues par `App.tsx` : passer aux filtres retire la page du graphe. Elles
  reviennent à leurs valeurs par défaut quand l'enquête se ferme, et n'y sont jamais enregistrées.
- Groupée selon le sitemap, une entité hors navigation prend le groupe de ses principales, de lien en lien, si elles n'en
  ont qu'un. Calculé depuis l'enquête, jamais depuis le graphe affiché : un filtre ou la case des entités liées ne déplace
  rien. Les catégories de Dynamics ne suivent pas les liens.
- Un lien entre entités (`core/entityLinks.ts`) n'ouvre aucun droit et n'ajoute aucune entité. Les droits d'une table de
  lignes viennent d'une autre liste, `core/lineTables.ts`, que l'enquête ne change pas.
- Import des relations : la passerelle rend la cascade brute, `core/parentalRelations.ts` décide laquelle est parentale. Les
  liens importés sont des liens ajoutés comme les autres.
- Relation native : `IsCustomRelationship` à faux, sans regarder ses tables. Mesuré en ligne : faux pour presque toutes les
  relations créées avec une table personnalisée (propriétaire, créé par, activités, notes), vrai pour celles propres aux
  applications Microsoft (`msdyn_`). `IsManaged` ne les départage pas : il est vrai aussi pour une solution managée du client.
- Projet Power BI (`core/powerBi.ts`, `core/powerBiGraph.ts`) : il décrit l'enquête, pas le graphe affiché. Aucune règle de droits
  en M ni en DAX : `core` la calcule à l'export et le projet reçoit des tables fixes. Ce que le rapport ne montre pas, il le dit.
  - `Scopes` donne la portée de chaque niveau, « équipe seulement » comprise. `GrantId` relie une attribution à ses droits : le
    rôle, plus `:team` quand un rôle « privilèges d'équipe seulement » vient d'une équipe.
  - `Examined` liste les actions étudiées de chaque cible : sans elle, « aucun droit », « indéterminé » et « action inexistante »
    donneraient la même case vide.
  - Power BI regroupe par nom, sans tenir compte de la casse. Tout nom affiché passe donc par `Unique` (M) ou `uniqueNames`.
  - Filtres sur les personnes, équipes et divisions : choisis d'avance dans les listes (`core/powerBiChoices.ts`). Une liste
    cherche par nom, donc `named` refait `Unique` étape par étape : changer l'un impose de changer l'autre. `Lost` nomme les choix
    que l'actualisation ne trouve plus : sans lui, une personne renommée disparaîtrait sans rien dire.
  - Power BI croise ses listes, alors qu'une équipe choisie désigne ses membres : ils sont donc choisis un à un.
  - La page d'extraction reste à part de la première : Power BI y garde les filtres de la dernière case choisie.
  - Au-delà de `LIMITS`, le graphe ne dessine rien : limite d'affichage, jamais une règle de droits. Le titre l'annonce, la
    matrice l'ignore. `LinkRank` et `LinkRights` sont alors vides toutes les deux, sinon les traits restent dans le visuel.
  - Aspect : `core/powerBiTheme.ts` pour tout le rapport, le visuel seulement pour ce que le thème n'impose pas (coins des boutons,
    zones de texte). Graphe : mêmes formes et mêmes couleurs que `ui/GraphCanvas.tsx`, à changer ensemble.
  - `.platform` : identifiants tirés de celui de l'enquête, pour que Fabric reconnaisse un nouvel export. Ne pas les tirer au
    hasard. Pas encore essayé avec Fabric ; Power BI Desktop garde ces fichiers tels quels en enregistrant.
- Une règle de droits non vérifiée s'affiche « ? », jamais comme un refus ni comme un accès.
- **Aucun texte affiché hors de `web/src/labels`**, boîtes de dialogue de XrmToolBox comprises : la page envoie leurs
  textes. La solution et l'application Dynamics aussi : `scripts/build.mjs` y écrit la section `solution` et `app.title`
  de chaque langue. Deux exceptions : le message d'échec de démarrage de WebView2, écrit en C# faute de page, et les
  libellés des ressources web dans `solution.config.json`, en anglais seulement.
- Actualiser relit seulement ce que l'écran utilise (`refresh` dans `App.tsx`). L'affichage reste en place jusqu'à la nouvelle
  lecture : le graphe ne dessine que `Access` (`useAccess.ts`), jamais l'annuaire du moment, qui peut être plus récent.
- Une actualisation moins complète que ce qui est affiché est un échec (`tolerate` dans `loadDirectory`) : une partie illisible
  passe pour vide, et l'enquête ouverte y perdrait ses choix.
- La langue change sans recharger la page. Lire `labels` au moment d'afficher, jamais dans une constante de module. Un
  texte gardé avant d'être affiché se garde comme fonction : `LabelError` pour une erreur, `Directory.warnings`.
- Deux langues indépendantes : celle de l'interface (`labels`) et celle des noms venus de l'environnement
  (`core/environmentLanguage.ts`). Les passerelles rendent toutes les traductions, `core` choisit : langue voulue, langue
  de base, nom logique. Une enquête garde les titres du sitemap dans toutes leurs langues.
- Ces deux langues se choisissent seulement sur le menu principal, donc jamais avec une enquête ouverte : l'ouverture relit
  les noms de l'enquête, rien d'autre ne le fait après un changement de langue.
- Un onglet de filtre a un seul mode, `include` ou `exclude`. Sans choix, il veut dire « tout » dans les deux modes, sauf
  les privilèges divers : toujours en `include`, et « aucun » sans choix.

### Compatibilité en ligne et on-premises

- Version minimale 8.2. L'endpoint Web API (`v8.2`, `v9.0`, `v9.1`, `v9.2`) vient de la version lue par `Xrm`.
- 8.2 n'a pas `role.isinherited` (repli dans `loadRoles`), et son contexte n'a ni `userSettings` ni `organizationSettings` :
  passer par `getUserId`, `getUserLcid` et `getOrgUniqueName`. Pas encore essayé sur un environnement 8.2 réel.
- Une solution par version visée. Ce qui change est dans `targets` de `solution/solution.config.json`, le reste dans
  `solution/templates` ; `scripts/build.mjs` assemble. Il lit les langues avec `runnerImport` de Vite, une API
  expérimentale : la vérifier en changeant de version de Vite. Contraintes apprises par
  [XSLT-Patch](https://github.com/benizz0/XSLT-Patch-Dynamics-365), sans essai d'import ici :
  - `generatedBy="CrmLive"` est refusé on-premises (`0x8004806B`) ; en ligne accepte `OnPremise` ;
  - le schéma de 8.2 refuse `OrganizationVersion` et `OrganizationSchemaType` dans `customizations.xml` (`0x8004801A`) ;
  - 8.2 refuse un nom de ressource web avec un tiret (`0x8004F117`).
- Application (`solution/templates/AppModule.xml`) : son seul composant est son sitemap, qui n'affiche que la ressource web.
  Absente de la cible 8.2, icône comprise : Unified Interface et les ressources web SVG arrivent avec la 9.0. Ses rôles sont
  désignés par leur modèle de rôle, identique dans tous les environnements. Paquet managé importé en ligne ; pas d'essai
  on-premises.
- Ancien client web : l'outil s'ouvre par la page de configuration de la solution (`ConfigurationPage`). Pas de bouton dans la
  liste des solutions : cet écran a sa propre barre (importer, exporter, cloner) et n'affiche pas les commandes du ruban
  `Mscrm.HomepageGrid.solution`. Vérifié en ligne seulement.
- Internet Explorer 11 n'est pas visé, même en 8.2 : l'interface est compilée en ES2020.
- Requêtes en FetchXML : c'est le seul langage commun à la Web API et à `IOrganizationService`. Toujours un tri, sans quoi
  la pagination peut répéter ou sauter des lignes.
- On-premises peut être en HTTP : pas d'API réservée aux contextes sécurisés (`crypto.randomUUID`, etc.) sans repli.
- Une URL trop longue passe par `$batch`.
- `roleprivileges` : en ligne, seuls les rôles racines ont des lignes (mesuré : aucune pour 1 052 copies). Les copies
  attribuées restent interrogées, faute d'avoir vérifié on-premises.
- Métadonnées par la Web API : pas plus de 100 conditions dans un filtre, et aucune sur `CascadeConfiguration`
  (`0x80044183`). Au-delà, `getRelationships` lit toutes les relations en une requête : mesuré plus rapide que des lots.

## Release

Publier une version :

1. Dans [CHANGELOG.md](CHANGELOG.md), écrire la section `## [x.y.z]` et la fusionner dans `main`. Sans elle, GitHub génère les
   notes.
2. Actions > **Release** > **Run workflow**, sur `main`, avec la version `x.y.z`. Ne pas la changer avant à la main : le
   workflow s'en charge.
3. Cocher « Publier sur NuGet » pour mettre aussi le plugin sur nuget.org et dans GitHub Packages. **Un paquet publié sur
   nuget.org est public et ne se supprime pas.** Une version sortie sans la case ne peut plus y aller : en publier une autre.

Si le job « Paquet NuGet » ou « Copie dans GitHub Packages » échoue, lire son message, puis le relancer seul avec
**Re-run failed jobs**. Relancer ne sert à rien si nuget.org répond « conflit » : version déjà publiée, ou identifiant réservé.

Avant la première publication sur NuGet : ajouter sur nuget.org une
[publication de confiance](https://learn.microsoft.com/nuget/nuget-org/trusted-publishing) pour ce dépôt et `release.yml`, et
créer dans GitHub la variable d'Actions `NUGET_USER` avec le nom du profil nuget.org. Le dépôt doit rester public : le workflow
refuse la case si la page du projet ne l'est pas. Ensuite, inscrire `Benizz0.XrmUserRolePrivilegeMapper` sur le
[magasin d'outils](https://www.xrmtoolbox.com/plugins/new/) de XrmToolBox.

À garder :

- La CI ne laisse aucun artefact et reste en lecture seule. Seul `release.yml` écrit, avec des droits donnés par job.
- Tout ce qui peut échouer passe avant le tag. Commit et tag partent en un seul push atomique.
- Si la création de la release échoue après ce push, le tag existe et le workflow refuse de recommencer : supprimer le tag,
  puis relancer avec la même version.
- Le paquet dépend de `XrmToolBox`, absent de nuget.org : le magasin d'outils y lit la version minimale. Jamais
  `XrmToolBoxPackage`. `scripts/release.mjs` prend cette version dans le csproj.
- Le paquet s'appelle `Benizz0.XrmUserRolePrivilegeMapper`, la DLL garde `UserRolePrivilegeMapper` : le dossier des enquêtes de
  XrmToolBox porte son nom. Une fois publié, l'identifiant ne change plus.
  `Bnz.XrmUserRolePrivilegeMapper` est refusé : identifiant réservé sur nuget.org.
- Version du paquet à trois nombres, celle de la DLL à quatre : XrmToolBox complète par un zéro avant de comparer
  (`Simplify` dans `XrmToolBox.ToolLibrary`).
- `iconUrl` vise la copie de l'icône embarquée que sert nuget.org. Pas encore essayé avec le magasin d'outils.

## Modèle de sécurité Dataverse

Points vérifiés dans la documentation Microsoft, faciles à casser par une simplification :

- `RetrieveUserPrivileges` ne rend que la portée « utilisateur » pour les privilèges reçus d'une équipe. L'accès est donc
  recalculé depuis `systemuserroles`, `teamroles`, `teammembership` et `roleprivileges`.
- `privilegedepthmask` : 1 utilisateur, 2 division, 4 division et enfants, 8 organisation.
- `role.isinherited` : 0 = privilèges d'équipe seulement, 1 = le membre les reçoit aussi directement.
- Hiérarchie : subordonné direct = lire, écrire, ajouter, ajouter à ; indirect = lire. Il faut d'abord avoir soi-même le
  privilège. En mode manager, la division compte ; en mode poste, non.
- `systemuser.accessmode` : 2 (Lecture) ne garde que la lecture. 3 (support Microsoft) aussi : non documenté, mesuré avec
  `RetrieveUserPrivileges`. 1 (Administratif) perd les données métier, mais la liste des tables n'est pas publiée : le
  calcul ne change pas, l'interface prévient.
- Privilège divers = privilège sans table. Le nom ne suffit pas à le reconnaître (`prvReadAuditSummary` commence comme une
  lecture de table) : `data/directory.ts` prend `accessright = 0` ou un `privilegeobjecttypecodes.objecttypecode = 0`,
  puis retire ceux que les métadonnées rattachent à une table.
- En mode d'accès restreint, un privilège divers ne reste que si son `accessright` vaut 1 (lecture). Mesuré sur le mode 3,
  supposé identique pour le mode 2. `prvPromoteToAdmin` fait exception : perdu malgré son `accessright`.
- Table de lignes (`quotedetail`, etc.) : aucun privilège propre, Dataverse contrôle ceux de la table principale. Lire
  demande « Lire », écrire « Écrire », supprimer « Ajouter à » (« Supprimer » n'y sert à rien), créer « Créer » et
  « Ajouter à ». La portée est celle de l'enregistrement principal. Documenté pour la 8.2 et mesuré en ligne sur les cinq
  tables, avec un écart : créer un `productpricelevel` demande aussi « Écrire » et, le plus souvent, « Ajouter » sur le
  produit.
- Pour mesurer un droit, attendre que le résultat soit stable : Dataverse annonce un changement de rôle dans
  `RetrieveUserPrivileges` avant que tous ses serveurs l'appliquent.
- Réglages dans `organization.orgdborgsettings` : `ManagersMustBeInSameOrParentBusinessUnitAsReports`,
  `AuthorizationEnableHSMForDisabledUsers`, `EnableOwnershipAcrossBusinessUnits`.

Une nouvelle règle s'accompagne d'un test dans `web/tests/access.test.ts`. Une nouvelle lecture dans `DataverseReader.cs`
s'accompagne d'un test qui vérifie la même forme que son équivalent Web API.

## Valeurs présentes à plusieurs endroits

`web/tests/repository.test.ts` vérifie les deux premières et les couleurs.

- Hôte virtuel `urpm.xrmtoolbox.local` : `WebViewHost.cs` et `detectHost.ts`.
- Version : `Properties/AssemblyInfo.cs`, `solution/solution.config.json`, `web/package.json`, `web/package-lock.json`. La
  changer avec `scripts\Set-Version.ps1`.
- Icône : `solution/icon.svg` pour l'application Dynamics, PNG de 32 et 80 px en base64 dans `AccessMapperPlugin.cs` pour
  XrmToolBox, et `UserRolePrivilegeMapper/icon.png` pour NuGet, copie du PNG de 80 px. Même dessin : changer l'un impose de
  refaire les autres. `PluginTests.cs` compare les couleurs, et les deux PNG de 80 px octet par octet.
- Couleurs du graphe et du rapport Power BI : `PALETTE` et `WARNING` dans `ui/labels.ts`, `:root` et `.notice.warning` dans
  `styles.css`.
- Nature d'une table (`custom`, `processFlow`) : même liste de propriétés dans `webApiGateway.ts` et `DataverseReader.cs`.
- Format d'enquête : le changer impose d'augmenter `SURVEY_VERSION` et de savoir relire l'ancien (`core/survey.ts`), une
  fois par version publiée de l'outil. Tant que le numéro en cours n'est dans aucune version publiée, il accueille les
  changements suivants ; `core/survey.ts` dit lequel.

## Pièges

- `net48`, comme XrmToolBox. Les versions NuGet épinglées dans le csproj suivent celles de `XrmToolBox.exe` : une version
  plus récente que l'hôte empêche le plugin de se charger.
- L'interface tient dans un seul fichier HTML, sans ressource externe. Dans XrmToolBox, une CSP bloque tout le réseau.
- `sitemap` : sans condition sur `isappaware`, Dataverse ne rend que le sitemap classique et tait ceux des apps. Il faut
  exactement `isappaware in (0, 1)` ; y ajouter « ou vide » annule l'effet. Lire par identifiant n'est pas concerné.
- Le FetchXML d'une vue ne passe pas tel quel dans `fetchAll` : ses `count`, `page` ou `top` contredisent la pagination, et
  `distinct` ne rend pas la clé primaire. `data/views.ts` n'en reprend que les filtres et les jointures. Certaines vues
  système n'ont pas de FetchXML du tout, seulement un `queryapi` interne à Dynamics.
- L'onglet d'une table dans l'éditeur de rôles n'est publié par aucune API : `core/entityCategories.ts` le tient à la main,
  avec sa source. Une table inconnue va dans « Autres », jamais dans un groupe supposé. Les flux de processus livrés avec
  Dynamics ont `IsCustomEntity` à faux : tester `IsBPFEntity` d'abord.
- Ni Graphviz ni PlantUML ne gardent l'ordre d'écriture. Graphviz ne l'impose que par une chaîne `rank=same` hors des
  `cluster`, PlantUML que par des liens cachés sans `package`. Vérifié avec les deux moteurs ; à refaire si on y touche.
- Power Query : une requête qui lit la source n'en cite aucune autre, sinon le pare-feu la bloque. `Table.Buffer` garde les
  jointures en mémoire : traduites en SQL, Dataverse les refuse quand deux colonnes ne diffèrent que par la casse.
- Projet Power BI : fichiers en UTF-8 sans BOM, schémas de Power BI Desktop 2.148 (octobre 2025). Le validateur de Microsoft
  (`scripts/check-power-bi.mjs`) contrôle les fichiers, pas l'affichage ni les requêtes : après un changement, l'essayer dans
  Power BI Desktop, et garder le projet généré hors du dépôt. Après la première actualisation, Power BI annonce des modifications
  en attente ; cause inconnue.
- Bouton « Précédent » de Power BI : il ramène à la dernière page vue, pas à celle d'où vient l'extraction. Le « Retour » de la
  page d'extraction vise donc la matrice ; le validateur de Microsoft s'en étonne (`PBIR_DRILLTHROUGH_BACK_BUTTON_MISSING`),
  seul avertissement que le contrôle accepte.
- Visuel Power BI : deux champs de même `nativeQueryRef` le mettent en erreur, ce que ni les schémas ni le validateur de Microsoft ne
  signalent. Dans une mesure lue trait par trait, pas de `FILTER(ALL(...))` : 28 secondes au lieu de 2 pour 3 000 personnes.
- Déplacer une ligne passe par les événements de pointeur, pas par le glisser-déposer du navigateur : il dépend de
  l'hôte et ne marche pas au doigt.
- PlantUML refuse une épaisseur de trait décimale et lit le fichier dans l'encodage du poste : accents et signes spéciaux
  sont codés `<U+XXXX>`. Un nom vient de Dataverse, donc chaque format de `core/graphText.ts` doit neutraliser le sien.
- Les appels `IOrganizationService` sont faits hors du thread d'interface et un par un.
- Les scripts PowerShell gardent leur BOM UTF-8 : Windows PowerShell 5.1 lit mal les accents sans lui.

## Conventions

- Commentaires, documentation et journaux techniques en français, sauf `README.md` et `README.nuget.md`, en anglais ;
  identifiants de code en anglais. Un texte d'interface s'ajoute dans chaque `label.<LCID>.ts`.
- `README.md` et `README.fr.md` disent la même chose, dans le même ordre : toute modification de l'un se reporte dans l'autre.
  Les écrans et les boutons y portent les noms de `label.1033.ts` et de `label.1036.ts`.
- `README.nuget.md` est la page du paquet sur nuget.org : un résumé de `README.md` pour XrmToolBox seulement, sans image, sans
  la solution Dynamics, avec des liens complets. Elle ne change sur nuget.org qu'avec une nouvelle version.
- `docs/graph.en.png` et `docs/graph.fr.png` montrent le même écran, chacun dans sa langue : si le graphe ou la fiche change,
  refaire les deux avec `npm run dev`.
- Un commentaire explique une raison ou une contrainte, pas ce que fait la ligne.
- Couleurs : `web/src/ui/styles.css` pour l'écran, `web/src/ui/labels.ts` pour le graphe, que Cytoscape dessine sans lire le
  CSS. Une couleur n'est jamais la seule information : la nature d'un élément se lit à sa forme, une portée aussi à l'épaisseur
  du trait, un message à son icône. `KIND_COLORS` ne sert qu'aux exports en texte, où tous les éléments ont la même forme.
- Un message passe par `ui/Notice.tsx` : échec, avertissement (l'affichage peut tromper, ou un choix est perdu) ou information.
  Une simple explication reste un texte gris, sans cadre d'avertissement.

## Confidentialité

Ne jamais ajouter au dépôt : enquête ou graphe exporté, réponse d'un environnement réel, URL d'organisation, nom ou
login de personne réelle, chaîne de connexion, jeton. Tests et démonstration utilisent des données inventées et le domaine
`demo.example`. Les images de `docs/` viennent de l'environnement fictif.

Aucun contrôle automatique ne le vérifie : relire le diff avant chaque commit. L'historique Git garde tout ce qui y est entré.

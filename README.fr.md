# User Role Privilege Mapper

**FR** - [EN](README.md)

[![CI](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/ci.yml/badge.svg)](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/ci.yml)
[![Release](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/release.yml/badge.svg)](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/release.yml)

Montre en graphe qui accède à quelles entités Dataverse / Dynamics 365, et pourquoi.

L'outil sert à auditer les rôles de sécurité, en lecture seule : il montre les droits en place, mais ne modifie ni rôle, ni
équipe, ni enregistrement. Ce qu'il révèle se corrige ensuite dans Dynamics, comme d'habitude.

La même interface tourne dans XrmToolBox et dans Dynamics (ressource web), en ligne comme on-premises.

![Écran du graphe : utilisateurs, équipes, rôles, entités et privilèges divers, reliés par des traits d'autant plus épais que la portée est large. Une utilisatrice est choisie : ses chemins ressortent, et sa fiche donne ses droits sur chaque entité](docs/graph.fr.png)

*Environnement fictif, dont la langue de base est le français : toutes les personnes et équipes de cette image sont
inventées.*

- **Tout le graphe** : utilisateurs, équipes, rôles et entités, regroupés par division, avec la portée de chaque droit.
- **L'origine d'un accès** : choisir une personne ou une entité, puis une action. Tous les chemins s'affichent : rôle
  direct, rôle reçu par une équipe, sécurité hiérarchique. Celui qui l'emporte est mis en avant.
- **Les privilèges divers** : droits sans table, comme l'export vers Excel ou la lecture de l'audit.
- **Des enquêtes** à enregistrer et à rejouer, créées à partir d'une app, d'un sitemap ou d'une solution.
- **Des exports** : image PNG, PlantUML, Mermaid, Graphviz DOT ou GraphML, et un projet Power BI pour un environnement en ligne.
- **En français ou en anglais.**

**Sommaire** : [Installer](#installer) · [Première enquête](#première-enquête) · [Lire le graphe](#lire-le-graphe) ·
[Aller plus loin](#aller-plus-loin) · [Où vont les données](#où-vont-les-données) · [Limites](#limites) ·
[Développer](#développer)

## Installer

Les fichiers sont dans les [releases](https://github.com/benizz0/XrmUserRolePrivilegeMapper/releases) : la DLL du plugin et
une solution managée par version de Dynamics. Avant la première release, ou pour une solution non managée, les compiler (voir
[Développer](#développer)).

L'outil lit avec les droits de la personne connectée. Pour un résultat complet, il faut pouvoir lire utilisateurs,
équipes, divisions, rôles et personnalisations dans toute l'organisation.

### Dans XrmToolBox

Il faut XrmToolBox 1.2026.9.78 ou plus récent, et le runtime Microsoft Edge WebView2.

- Une fois l'outil inscrit au magasin de XrmToolBox, l'installer depuis **Tool Library**.
- Sinon, fermer XrmToolBox, copier `UserRolePrivilegeMapper.dll` dans `%AppData%\MscrmTools\XrmToolBox\Plugins`, puis le
  rouvrir.

### Dans Dynamics

Il faut Dynamics 365 / Dataverse 8.2 ou plus récent, et un navigateur à jour (Edge, Chrome, Firefox). Pas Internet
Explorer 11.

Importer le zip qui correspond à la version :

| Environnement | Zip à prendre | Contient l'application |
|---|---|---|
| En ligne (Dataverse) | `…_crm92_managed.zip` | Oui |
| On-premises 9.1 | `…_crm91_managed.zip` | Oui |
| On-premises 8.2 ou 9.0 | `…_crm82_managed.zip` | Non |

Sans le suffixe `_managed`, la solution est non managée : seulement pour un environnement de développement. L'interface est
la même dans tous les zips. Dynamics refuse une solution d'une version plus récente que la sienne.

Trois façons d'ouvrir l'outil :

- **L'application « Cartographie des accès »**, dans la liste des applications (« User Role Privilege Mapper » en anglais).
- **La solution elle-même** : Paramètres > Solutions, ouvrir la solution, puis « Configuration ». C'est l'accès à utiliser dans
  l'ancien client web, 8.2 compris.
- **L'adresse** `<organisation>/WebResources/bnz_/accessmapper/index.html`, ou cette ressource web ajoutée au sitemap d'une app.

L'application est donnée d'office aux rôles Administrateur système et Personnalisateur de système. Pour l'ouvrir à un autre
rôle, l'ajouter dans « Gérer les rôles » de l'application ; ce rôle doit aussi pouvoir lire les applications pilotées par modèle
et les ressources web. Voir l'application ne donne aucun droit sur les données.

## Première enquête

1. **Depuis une app** : choisir l'app. L'outil propose ses entités et celles atteintes par ses formulaires, ses vues et ses
   dépendances, avec la raison de chacune. Décocher ce qui n'intéresse pas, puis **Ajouter à l'enquête**. **Depuis un
   sitemap** et **Depuis une solution** marchent de la même façon.
2. Affiner dans les onglets, à gauche : quelques entités, une équipe ou une division. Chaque onglet a son mode : « Inclure
   seulement les choisis » ou « Exclure les choisis ». Sans choix, tout est retenu, sauf pour les privilèges divers, où rien
   ne l'est.
3. **Afficher le graphe**, puis cliquer une personne, un rôle, une entité ou un privilège pour ouvrir sa fiche.
4. Dans la fiche, choisir une case du tableau : seuls restent les chemins qui donnent cet accès.
5. **Enregistrer** pour retrouver l'enquête, ou **Exporter en JSON** pour la rejouer ailleurs.

Un graphe se lit bien jusqu'à une dizaine d'entités. Pour une question précise (« qui peut supprimer un compte ? »), une
seule suffit.

## Lire le graphe

- **Forme** : bouts ronds pour une personne, coins arrondis pour une équipe, coins coupés pour un rôle, angles droits pour une
  entité ou un privilège.
- **Trait épais et foncé** : portée large. Du plus fin au plus épais : utilisateur, division, division et enfants,
  organisation.
- **Double bordure** : plusieurs personnes aux accès identiques. Décocher « Regrouper les accès identiques » les sépare.
- **Trait gris**, noir sur un chemin choisi : équipe d'une personne, ou rôle attribué. Il n'a pas de portée.
- **Pointillés, à gauche des personnes** : sécurité hiérarchique, du manager vers les personnes dont il voit les
  enregistrements.
- **Points, à droite des entités** : entités liées. Ce n'est pas un accès.
- **Bordure en pointillés** : table de lignes, dont les droits viennent de sa table principale.
- **Chemin masqué** : un filtre change l'affichage, jamais le calcul. Si un rôle écarté ou une équipe masquée donne aussi
  l'accès, la fiche le signale.

La légende est sous le graphe. Dans la fiche, chaque chemin se lit de haut en bas : l'équipe ou l'attribution directe, le
rôle, la portée, puis ce qu'elle ouvre. Le bord gauche de la fiche se tire pour changer sa largeur ; au clavier, flèches
gauche et droite, Début et Fin.

### Au-dessus du graphe

- **Trouver dans le graphe** : cherche par nom, ou par nature (« rôle » les donne tous), et ouvre la fiche de l'élément choisi.
- **Action** : en choisir une ou plusieurs ne garde que les traits qui en donnent au moins une. Le trait prend la portée la plus
  large ; l'infobulle donne celle de chaque action. Rien de choisi veut dire « Toutes ». Les exports suivent. Au-delà de quatre
  actions étudiées, elles sont dans un menu.
- **Exporter le graphe** : l'export suit les filtres, le regroupement et l'ordre affichés. Mermaid place lui-même les éléments :
  lui seul peut s'écarter de cet ordre. Le [projet Power BI](#ouvrir-une-enquête-dans-power-bi) décrit l'enquête, pas le graphe
  affiché.
- **Options du graphe** : ouvre leur panneau, à droite du graphe.

### Options du graphe

Elles restent en place tant que l'enquête est ouverte, même en passant par les filtres ; elles ne sont pas enregistrées avec
elle.

- **Entités** : « Groupées comme dans Dynamics » suit les catégories de l'éditeur de rôles. « Groupées selon le sitemap » suit
  ses zones et ses groupes, quand l'enquête vient d'une app ou d'un sitemap. Une entité absente de la navigation rejoint alors
  le groupe de l'entité principale à laquelle elle est liée : les lignes de devis vont avec le devis. Liée à des groupes
  différents, elle reste « Hors du sitemap ».
- **Garder proches les entités liées** : place côte à côte un devis et ses lignes, une opportunité et sa clôture.
- **Vue aérée** : répartit chaque colonne sur la hauteur de la plus haute, pour des traits moins serrés. L'image PNG la suit.
- **Espace entre les colonnes** et **Éléments en hauteur avant repli** : deux curseurs règlent la disposition. Avec des
  groupes, une colonne peut dépasser cette hauteur : chaque groupe garde au moins une ligne. L'image PNG suit, les formats texte
  ne gardent que l'ordre.

## Aller plus loin

### Régler une enquête

- **Choix par une vue** : dans les onglets des utilisateurs et des équipes, une vue Dynamics, système ou personnelle, réduit la
  liste. « Choisir les N trouvés » prend tout son résultat.
- **Utilisateurs d'application** : une case masque dans la liste les noms qui commencent par « # ». Un choix masqué, ou absent
  du graphe faute de l'option « Utilisateurs d'application », est signalé.
- **Sans les équipes** : l'option « Ne pas afficher les équipes dans le graphe », enregistrée avec l'enquête, retire leur
  colonne et les rôles reçus d'elles. Une personne sans rôle direct n'est plus dessinée ; elle reste comptée sous le graphe.
- **Ordre dans le graphe** : « Manuel » fixe la place des éléments choisis.
- **Liens entre entités** : l'onglet retire un lien fourni ou en ajoute un. **Importer les relations** y propose les relations
  parentales de l'environnement, tables personnalisées comprises, entre les entités que retient l'enquête. **Masquer les
  relations natives** n'y laisse que les personnalisées ; celles des applications Microsoft (`msdyn_`) en font partie. Un lien
  ne change aucun accès.

### Passer d'un environnement à l'autre

La liste montre les enquêtes de l'environnement connecté, reconnu à son GUID d'organisation. Les autres sont dans le
volet « Autres environnements » : « Copier dans cet environnement » crée une enquête à part, sans toucher à
l'originale. Un JSON importé d'ailleurs est copié de la même façon. Les éléments sont retrouvés par leur nom, et ceux qui
manquent sont signalés. Le GUID d'un environnement est supposé unique : c'est à l'administrateur d'y veiller.

### Actualiser

**Actualiser**, la flèche en cercle à côté de l'heure de la dernière lecture, relit ce que montre l'écran sans rouvrir
l'outil :

- la liste relit les enquêtes enregistrées ;
- les filtres relisent les éléments proposés et les vues ;
- le graphe relit les rôles, équipes, utilisateurs et privilèges.

L'enquête non enregistrée, l'élément choisi et les options restent. En cas d'échec, l'affichage est conservé, avec un message.

### Changer de langue

Sous **Langues**, en haut à droite du menu principal :

- **Langue de l'interface** : au départ, celle réglée dans Dynamics, ou celle de Windows dans XrmToolBox, et l'anglais pour
  toute autre langue. Le choix est gardé. Les exports suivent la même langue.
- **Langue des noms venus de l'environnement** : affiche les tables et les titres du sitemap dans une des langues activées dans
  l'environnement. Au départ, celle de la personne connectée. Sans traduction, c'est la langue de base, puis le nom logique.

### Ouvrir une enquête dans Power BI

**Exporter le graphe**, puis **Projet Power BI**, donne un `.zip` pour Power BI Desktop. Seulement pour un environnement en ligne,
dont l'adresse finit par `dynamics.com` et dont le point de terminaison TDS est actif, comme il l'est par défaut.

1. Décompresser l'archive, puis ouvrir `Access.pbip`.
2. Cliquer sur **Actualiser maintenant** et se connecter à Dataverse. Si Power BI signale ensuite des modifications en attente,
   cliquer sur **Appliquer les modifications**.
3. Filtrer avec les listes de gauche ; taper un nom pour le trouver. Elles s'ouvrent sur les filtres de l'enquête. **Tout
   effacer** les vide, sauf l'action du tableau, qui en a toujours une.

Trois pages :

- **Carte des accès** : un graphe proche de celui de l'outil, avec les mêmes formes et les mêmes couleurs. Survoler un élément met
  en avant tout ce qui y mène et tout ce qu'il ouvre. Au-delà de 200 utilisateurs ou de 5 000 liens, rien n'est dessiné tant que
  les listes ne réduisent pas le choix, et le titre le dit.
- **Qui accède à quoi** : un tableau des utilisateurs par division, avec la portée la plus large de chacun pour l'action choisie.
  « – » : aucun droit trouvé, « ? » : droit indéterminé. Un clic droit sur une case, puis **Extraire**, montre les rôles et les
  équipes qui donnent ce droit. Ce tableau n'a pas de limite d'utilisateurs.
- **À lire** : comment lire chaque page, et ce que le rapport ne montre pas.

« Équipe seulement » désigne un rôle qui, reçu d'une équipe, ne couvre au niveau Utilisateur que les enregistrements de cette
équipe. Deux éléments de même nom sont complétés, par exemple par un identifiant ou une division. L'environnement et la date de
dernière lecture sont en haut du graphe et du tableau.

Le rapport relit Dataverse à chaque actualisation, avec des requêtes déjà écrites. Il porte sur les entités, les privilèges, les
rôles et les actions de l'enquête, tels qu'à l'export. Les filtres sur les utilisateurs, les équipes et les divisions sont choisis
d'avance dans les listes, et modifiables.

Le projet peut aller dans Git, puis dans Fabric : il a les fichiers `.platform` attendus, et un nouvel export de la même enquête
garde les mêmes identifiants.

Trois différences avec l'outil :

- ces choix datent de l'export. D'une équipe choisie, seuls les membres d'alors sont cochés. Un élément renommé ou désactivé depuis
  n'est plus trouvé : le rapport le nomme sous le titre. Les options du graphe ne sont pas reprises ;
- il ne montre ni la sécurité hiérarchique, ni la propriété des enregistrements entre divisions, ni le chemin qui l'emporte ;
- le graphe utilise Deneb, un visuel que Power BI télécharge depuis AppSource : l'organisation doit l'autoriser. Le tableau s'en
  passe.

## Où vont les données

L'outil ne fait que lire Dataverse et n'envoie rien ailleurs. Une enquête est un fichier JSON, au même format partout :

- XrmToolBox : `Settings\UserRolePrivilegeMapper\Surveys`, un fichier par enquête ;
- Dynamics : stockage interne du navigateur ;
- export et import possibles dans les deux cas.

Le choix de langue est gardé au même endroit : `Settings\UserRolePrivilegeMapper\language.txt`, ou le navigateur.

**Une enquête contient des noms, des logins, l'URL et le GUID de l'environnement ; un graphe exporté contient des noms et les
droits de chacun.** Ne pas les publier, ni les joindre à un ticket, ni les ajouter à ce dépôt. De même pour un projet Power BI : il
contient l'URL de l'environnement, les noms choisis dans les filtres et, une fois actualisé et enregistré, les noms, logins et
droits de tous ceux qu'il lit.

## Limites

### Calcul des accès

- Partages d'enregistrements et sécurité au niveau des colonnes : non pris en compte.
- Mode d'accès Administratif : Dataverse retire les données métier sans publier la liste des tables. Les accès affichés
  sont alors trop larges ; la fiche de la personne le signale.
- Compte de support Microsoft : ramené à la lecture, mais Dataverse réduit aussi la portée de certaines lectures.
- Tables retirées de la sécurité hiérarchique : aucun attribut documenté ne les liste, elles sont traitées comme actives.
- Équipes liées à un groupe Entra ID : Dataverse n'y ajoute un membre qu'à sa connexion. Les autres n'apparaissent pas.
- Tables de lignes (produits d'une opportunité, d'un devis, d'une commande ou d'une facture, éléments de tarif) : elles
  n'ont aucun privilège propre, donc l'outil lit ceux de la table principale. Supprimer une ligne y demande « Ajouter à »,
  pas « Supprimer » : un rôle de lecture qui a « Ajouter à » peut donc effacer des lignes. Créer est marqué « ? », car il
  faut plusieurs droits, qui peuvent venir de rôles différents. Les autres tables sans privilège n'apparaissent pas.
- Dynamics 8.2 : Microsoft ne le prend plus en charge depuis janvier 2026. Il ne dit pas si un rôle d'équipe s'applique aussi au
  membre : la portée « utilisateur » reçue d'une équipe y est limitée aux enregistrements de l'équipe, et l'outil le signale.

### Interface

- Privilèges divers : Dataverse ne publie pas leur libellé. Les plus courants ont un nom dans la langue de l'interface,
  les autres un nom tiré de leur nom technique, toujours affiché à côté.
- Actualiser le graphe ne relit pas les tables : une table ajoutée ou renommée apparaît en actualisant depuis les filtres.
- Un élément choisi puis supprimé dans Dynamics quitte l'enquête ouverte à l'actualisation, avec un message. Si c'était le seul
  de son onglet, cet onglet ne filtre plus rien.
- Les deux langues se choisissent sur le menu principal, pas dans une enquête ouverte : enregistrer avant d'y revenir.
- La langue des noms ne change que les tables et les titres du sitemap, et revient à celle de la personne à chaque
  ouverture de l'outil. Les noms de vues, de formulaires et d'apps restent dans la langue où Dataverse les donne ; rôles, équipes et
  divisions n'ont qu'un nom.
- Vues : elles servent seulement à choisir. L'enquête garde les personnes et les équipes choisies, pas la vue : elle ne suit
  pas ses changements. Une vue comme « mes équipes » dépend de la personne connectée. Une vue limitée à ses premières lignes
  (`top`) rend ici tout ce que ses filtres acceptent. Quelques vues système calculées par Dynamics, comme « Utilisateurs sans
  rôles de sécurité attribués », n'ont pas de requête lisible et ne sont pas proposées.
- La case « Masquer les utilisateurs dont le nom commence par « # » » suit le nom, pas la nature du compte : plusieurs comptes
  d'application de Microsoft n'ont pas de « # » et restent dans la liste. Elle n'est pas gardée dans l'enquête.
- Si WebView2 ne démarre pas dans XrmToolBox, le message n'existe qu'en français et en anglais.

## Développer

Il faut Node.js 20.19+ ou 22.12+, et Visual Studio ou le SDK .NET avec prise en charge des fichiers `.slnx`. Le plugin et
ses tests se compilent sous Windows ; l'interface, partout.

L'interface se travaille seule, sur un environnement fictif, sans Dynamics ni XrmToolBox :

```powershell
npm --prefix web ci
npm --prefix web run dev
```

### Scripts

| Script | Rôle |
|---|---|
| `scripts\Invoke-Checks.ps1` | Tous les contrôles de la CI, en local. À lancer avant une pull request. |
| `scripts\Build-Solution.ps1 -All` | Solutions Dynamics de toutes les versions visées, non managées et managées, dans `solution\bin`. |
| `scripts\Build-Solution.ps1 -Target 8.2` | Seulement celles d'une version : 8.2, 9.1 ou 9.2. |
| `scripts\Build-Package.ps1` | Paquet NuGet du plugin déjà compilé en Release, dans `UserRolePrivilegeMapper\bin\Package`. Ne publie rien. |
| `scripts\Install-Plugin.ps1` | Compile le plugin et le copie dans XrmToolBox, qui doit être fermé. |
| `scripts\Set-Version.ps1 1.2.0` | Change la version du plugin, de la solution et de l'interface. |

Si Windows refuse de les lancer : `powershell -ExecutionPolicy Bypass -File scripts\Invoke-Checks.ps1`.

Pour compiler le plugin seul, interface comprise : `dotnet build UserRolePrivilegeMapper.slnx -c Release`.

### Tests

| Dossier | Couvre | Commande |
|---|---|---|
| `web/tests/` | Règles de sécurité, enquêtes, graphe, exports, accès aux données, parcours dans l'interface | `npm --prefix web test` |
| `UserRolePrivilegeMapper.Tests/` | Relais vers `IOrganizationService`, fichiers d'enquête, métadonnées lues par XrmToolBox | `dotnet test UserRolePrivilegeMapper.Tests` |

Aucun test ne contacte un environnement réel. Le dessin du graphe et la fenêtre WebView2 ne sont pas couverts : les
regarder à l'écran.

La [CI](.github/workflows/ci.yml) lance ces contrôles à chaque pull request et à chaque arrivée sur `main`. Elle assemble
aussi les solutions et le paquet NuGet, sans rien garder.

### Ajouter une langue

Tous les textes d'une langue sont dans un fichier, nommé par son LCID comme dans Dynamics :
`web/src/labels/label.1036.ts` pour le français. Pour en ajouter une :

1. Copier `label.1036.ts` sous le LCID voulu, par exemple `label.1031.ts` pour l'allemand.
2. Y changer `LOCALE` et `name`, puis traduire les textes. Un texte absent fait échouer `npm --prefix web run typecheck`,
   et un `LOCALE` oublié, `npm --prefix web test`.

Rien d'autre à changer : la langue apparaît dans la liste, et toutes ses variantes régionales la reçoivent. La solution et
l'application Dynamics la reçoivent aussi à la prochaine compilation.

### Organisation du dépôt

| Dossier | Rôle |
|---|---|
| `web/` | Interface et calcul des accès (TypeScript), compilés en un seul fichier HTML. |
| `UserRolePrivilegeMapper/` | Plugin XrmToolBox : affiche l'interface dans WebView2 et relaie vers `IOrganizationService`. |
| `UserRolePrivilegeMapper.Tests/` | Tests du plugin. |
| `solution/` | Modèles de la solution Dynamics et versions visées. |
| `scripts/` | Compilation, paquet, installation, version, release et contrôles. |

Règles d'architecture, modèle de sécurité et pièges connus : [AGENTS.md](AGENTS.md), en français.

## Licence

MIT : [LICENSE](LICENSE).

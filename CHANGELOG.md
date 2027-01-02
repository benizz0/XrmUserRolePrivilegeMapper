# Versions

La section d'une version devient les notes de sa release et de son paquet NuGet. Sans section, GitHub génère les notes.

Format inspiré de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

## [Non publié]

- Export vers Power BI, pour un environnement en ligne : un projet dont les requêtes relisent Dataverse, avec un graphe proche de
  celui de l'outil et un tableau « Qui accède à quoi » par personne et par entité. Il a les formes et les couleurs de l'outil, et
  ses listes s'ouvrent sur les filtres de l'enquête. Il ne montre pas la sécurité hiérarchique. Au-delà de 200 personnes ou de
  5 000 liens, son graphe attend un choix plus étroit.
- Nouvelle présentation de tous les écrans. Aucun calcul ne change, et les enquêtes enregistrées s'ouvrent comme avant.
  - Graphe : la nature d'un élément se lit à sa forme, les options sont à droite, l'export et les actions dans la barre.
  - Recherche dans le graphe : par nom ou par nature, dans une liste.
  - Fiche : chaque chemin d'accès se lit étape par étape, sous le tableau des droits.
  - Filtres : les onglets à gauche, la liste au centre, les réglages de l'enquête à droite.
  - Import : l'étape en cours s'affiche, et les entités proposées tiennent sur une ligne chacune.
  - Échecs, avertissements et informations se distinguent par leur icône et leur couleur.
  - L'emplacement des enquêtes et le rappel sur les partages d'enregistrements quittent l'écran ; le README les donne.
- Import des relations : une case masque les relations natives, pour ne garder que les personnalisées.
- Filtres : la description d'une enquête s'agrandit seulement en hauteur et ne passe plus sous la liste.
- Liens entre entités : chaque entité se choisit dans une liste avec recherche, par nom d'affichage ou nom logique.
- Grands environnements : bien moins de requêtes pour lire les droits quand une enquête porte sur beaucoup d'entités.
- Graphe : « Tout voir » montre aussi un très grand graphe en entier, et l'avertissement avant de dessiner tient compte du
  nombre de traits.

## [1.0.2]

- La page du paquet sur nuget.org présente l'outil, son installation et ses limites. L'outil ne change pas.

## [1.0.1] - 2026-12-28

- Première version publiée sur NuGet, sous le nom `Benizz0.XrmUserRolePrivilegeMapper`. L'outil ne change pas.
- Le paquet de la 1.0.0 n'y est pas : nuget.org avait refusé son identifiant, déjà réservé.

## [1.0.0] - 2026-12-28

Première version, en lecture seule : l'outil ne modifie ni rôle, ni équipe, ni enregistrement.

### Accès

- Graphe des accès Dataverse : utilisateurs, équipes, rôles, entités et privilèges divers, regroupés par division, avec la
  portée de chaque droit.
- Origine de chaque accès : rôle direct, rôle reçu par une équipe, sécurité hiérarchique. Le chemin qui l'emporte est mis en
  avant.
- Tables de lignes, comme les produits d'un devis : droits calculés depuis ceux de la table principale.
- Mode d'accès de l'utilisateur pris en compte. Une règle non vérifiée s'affiche « ? ».

### Enquêtes

- Création à partir d'une app, d'un sitemap ou d'une solution, enregistrement, export et import en JSON.
- Enquêtes rangées par environnement, avec copie de l'un à l'autre.
- Filtres par onglet, pour inclure ou exclure. Utilisateurs et équipes se choisissent aussi avec une vue Dynamics.
- Options pour masquer les équipes et les utilisateurs d'application.
- Liens entre entités, à ajouter, à retirer ou à importer depuis les relations parentales de l'environnement.

### Graphe

- Choix d'une ou plusieurs actions, recherche et fiche de détail redimensionnable.
- Entités groupées comme dans Dynamics ou selon le sitemap, ordre manuel, vue aérée et réglages de disposition.
- Actualisation des données sans rouvrir l'outil.
- Exports : image PNG, PlantUML, Mermaid, Graphviz DOT et GraphML.

### Hôtes et langues

- Même interface dans XrmToolBox et dans Dynamics (8.2, 9.1 et en ligne).
- Interface en français et en anglais. Les noms venus de l'environnement ont leur propre choix de langue.

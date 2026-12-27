/**
 * Dataverse ne publie pas de libellé pour ces privilèges, seulement un nom technique.
 * Intitulés de l'éditeur de rôles, d'après la documentation Microsoft (« Privilèges divers » et « confidentialité »).
 */
const LABELS: Record<string, string> = {
  prvActOnBehalfOfAnotherUser: "Agir au nom d'un autre utilisateur",
  prvActivateBusinessProcessFlow: 'Activer les flux des processus métier',
  prvActivateBusinessRule: 'Activer les règles métier',
  prvActivateSynchronousWorkflow: 'Activer les processus en temps réel',
  prvAddressBook: "Carnet d'adresses Dynamics 365",
  prvAdminFilter: 'Gérer les filtres de synchronisation utilisateur',
  prvAllowQuickCampaign: 'Créer une campagne rapide',
  prvAllowTDSAccess: 'Accéder au point de terminaison TDS',
  prvApproveKnowledgeArticle: 'Approuver des articles de connaissances',
  prvApproveRejectEmailAddress: 'Approuver les adresses de messagerie',
  prvAssignManager: 'Attribuer un responsable à un utilisateur',
  prvAssignPosition: 'Attribuer un poste à un utilisateur',
  prvAssignTerritory: 'Attribuer un secteur à un utilisateur',
  prvBrowseAvailability: 'Parcourir la disponibilité',
  prvBulkDelete: 'Suppression en bloc',
  prvBulkEdit: 'Modification en bloc',
  prvBypassCustomBusinessLogic: 'Contourner la logique métier personnalisée',
  prvBypassCustomPlugins: 'Contourner les plug-ins personnalisés',
  prvConfigureInternetMarketing: 'Configurer le module marketing Internet',
  prvConfigureSharePoint: "Exécuter l'Assistant d'intégration SharePoint",
  prvConfigureYammer: 'Configurer Yammer',
  prvCreateOrgEmailTemplates: 'Publier les modèles de courrier électronique',
  prvCreateOwnCalendar: 'Créer son propre calendrier',
  prvDeleteAuditPartitions: "Supprimer les partitions d'audit",
  prvDeleteOwnCalendar: 'Supprimer son propre calendrier',
  prvDeleteRecordChangeHistory: "Supprimer l'historique d'audit d'un enregistrement",
  prvDisableBusinessUnit: 'Activer ou désactiver une division',
  prvDisableUser: 'Activer ou désactiver un utilisateur',
  prvDocumentGeneration: 'Génération de documents',
  prvExportCustomization: 'Exporter les personnalisations',
  prvExportToExcel: 'Exporter vers Excel',
  prvFlow: 'Exécuter les flux',
  prvGoOffline: 'Passer hors connexion dans Outlook',
  prvISVExtensions: "Extensions d'ISV",
  prvImportCustomization: 'Importer les personnalisations',
  prvLanguageSettings: 'Paramètres de langue',
  prvLearningPath: "Création du parcours d'apprentissage",
  prvMailMerge: 'Publipostage',
  prvMerge: 'Fusionner',
  prvOverrideCreatedOnCreatedBy: "Remplacer la date de création ou l'auteur à l'import",
  prvOverridePriceEngineInvoice: 'Remplacer la tarification des factures',
  prvOverridePriceEngineOpportunity: 'Remplacer la tarification des opportunités',
  prvOverridePriceEngineOrder: 'Remplacer la tarification des commandes',
  prvOverridePriceEngineQuote: 'Remplacer la tarification des devis',
  prvPrint: 'Imprimer',
  prvPromoteToAdmin: 'Promouvoir un utilisateur administrateur',
  prvPublishArticle: 'Publier des articles',
  prvPublishCustomization: 'Publier les personnalisations',
  prvPublishDuplicateRule: 'Publier les règles de détection des doublons',
  prvPublishKnowledgeArticle: 'Publier des articles de connaissances',
  prvPublishOrgMailMergeTemplate: 'Publier les modèles de publipostage',
  prvPublishOrgReport: 'Publier les rapports',
  prvPublishRSReport: 'Ajouter des rapports Reporting Services',
  prvQOIOverrideDelete: 'Supprimer devis, commandes et factures non modifiables',
  prvReadAuditPartitions: "Afficher les partitions d'audit",
  prvReadAuditSummary: "Afficher la synthèse d'audit",
  prvReadLicense: 'Lire les informations de licence',
  prvReadOwnCalendar: 'Lire son propre calendrier',
  prvReadRecordAuditHistory: "Afficher l'historique d'audit",
  prvReparentBusinessUnit: 'Changer la division parente',
  prvReparentTeam: "Changer la division d'une équipe",
  prvReparentUser: "Changer la division d'un utilisateur",
  prvRetrieveMultipleSocialInsights: 'Récupérer Social Insights',
  prvRollupGoal: 'Recalculer les objectifs',
  prvSearchAvailability: 'Rechercher la disponibilité',
  prvSendAsUser: "Envoyer du courrier au nom d'un autre utilisateur",
  prvSendInviteForLive: 'Envoyer une invitation',
  prvSyncToOutlook: 'Synchroniser avec Outlook',
  prvTurnDevErrorsOnOff: 'Activer le traçage',
  prvUseInternetMarketing: 'Utiliser le module marketing Internet',
  prvUseOfficeApps: "Utiliser l'application pour Outlook",
  prvUseTabletApp: 'Dynamics 365 pour mobiles',
  prvWebMailMerge: 'Publipostage Web',
  prvWorkflowExecution: 'Exécuter les tâches de flux de travail',
  prvWriteHierarchicalSecurityConfiguration: 'Changer les paramètres de sécurité hiérarchique',
  prvWriteOwnCalendar: 'Modifier son propre calendrier',
};

/** À défaut d'intitulé connu, le nom technique découpé en mots. */
export function privilegeLabel(name: string): string {
  return (
    LABELS[name] ??
    name
      .replace(/^prv/, '')
      .replace(/_/g, ' ')
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
  );
}

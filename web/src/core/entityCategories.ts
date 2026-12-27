import type { EntityInfo } from './model';

/**
 * Onglets de l'éditeur de rôles, dans son ordre. Dataverse ne publie pas l'onglet d'une table : la liste est tenue à la
 * main d'après la documentation, avec au moins une table par ligne de l'éditeur : voir `shared` pour les autres.
 * https://learn.microsoft.com/previous-versions/dynamicscrm-2016/developers-guide/hh547441(v=crm.8)
 * `actioncard` et `appmodule`, plus récentes :
 * https://learn.microsoft.com/troubleshoot/power-platform/dataverse/d365-app-outlook/privilege-error-occurs-when-using-dynamics-365-app-for-outlook
 */
const STANDARD: readonly (readonly [label: string, tables: string])[] = [
  [
    'Enregistrements principaux',
    `account actioncard activitypointer annotation applicationfile businessunitnewsarticle category connection
    connectionrole contact customeropportunityrole customerrelationship dataperformance duplicaterule feedback import
    importfile importmap languagelocale lead mailmergetemplate mobileofflineprofile opportunity post postfollow queue
    recommendeddocument relationshiprole report savedorginsightsconfiguration sharepointdocumentlocation sharepointsite
    socialprofile subject syncerror task template tracelog userentityinstancedata userentityuisettings userform usermapping
    userquery userqueryvisualization webwizard wizardaccessprivilege wizardpage`,
  ],
  ['Marketing', 'campaign list'],
  [
    'Ventes',
    `competitor dynamicproperty dynamicpropertyassociation dynamicpropertyinstance dynamicpropertyoptionsetitem invoice
    pricelevel product quote salesliterature salesorder territory`,
  ],
  [
    'Service',
    `bookableresource bookableresourcebooking bookableresourcebookingheader bookableresourcecategory
    bookableresourcecategoryassn bookableresourcecharacteristic bookableresourcegroup bookingstatus characteristic
    contract contracttemplate incident kbarticle kbarticletemplate knowledgearticle knowledgearticleviews ratingmodel
    ratingvalue`,
  ],
  [
    "Gestion de l'entreprise",
    `businessunit channelpropertygroup documenttemplate emailserverprofile fieldsecurityprofile goal goalrollupquery
    mailbox mailboxtrackingfolder metric organization personaldocumenttemplate position principalobjectattributeaccess
    principalsyncattributemap role syncattributemappingprofile systemuser team transactioncurrency usersettings`,
  ],
  [
    'Gestion des services',
    `calendar convertrule entitlement entitlementtemplate equipment knowledgebaserecord routingrule service site sla
    slakpiinstance`,
  ],
  [
    'Personnalisation',
    `appmodule asyncoperation attribute attributemap complexcontrol customcontrol customcontroldefaultconfig
    customcontrolresource entity entitykey entitymap hierarchyrule importjob optionset pluginassembly plugintracelog
    plugintype processsession publisher relationship savedquery savedqueryvisualization sdkmessage
    sdkmessageprocessingstep sdkmessageprocessingstepimage sdkmessageprocessingstepsecureconfig serviceendpoint sitemap
    solution systemapplicationmetadata systemform userapplicationmetadata webresource workflow`,
  ],
];
const PROCESS_FLOWS = "Flux de processus d'entreprise";
const CUSTOM = 'Tables personnalisées';
const OTHERS = 'Autres';

export const CATEGORIES: readonly string[] = [...STANDARD.map(([label]) => label), PROCESS_FLOWS, CUSTOM, OTHERS];

const BY_TABLE = new Map(STANDARD.flatMap(([label, tables]) => tables.split(/\s+/).map((t) => [t, label] as const)));

/** Catégorie de chaque table. Une table standard absente de la liste va dans « Autres » : aucune n'est devinée. */
export function entityCategories(entities: readonly EntityInfo[]): Map<string, string> {
  // Des tables qui partagent un privilège sont sur la même ligne de l'éditeur : tâches et e-mails sur « Activité ».
  const byPrivilege = new Map<string, string>();
  for (const entity of entities) {
    const label = BY_TABLE.get(entity.logicalName);
    if (label) for (const p of entity.privileges) if (!byPrivilege.has(p.id)) byPrivilege.set(p.id, label);
  }
  const shared = (e: EntityInfo) => e.privileges.map((p) => byPrivilege.get(p.id)).find((label) => label !== undefined);
  return new Map(
    entities.map((e) => [
      e.logicalName,
      // Les flux livrés avec Dynamics ne sont pas des tables personnalisées : à tester en premier.
      e.processFlow ? PROCESS_FLOWS : BY_TABLE.get(e.logicalName) ?? shared(e) ?? (e.custom ? CUSTOM : OTHERS),
    ]),
  );
}

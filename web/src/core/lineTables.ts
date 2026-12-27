import type { Action, EntityInfo, Securable } from './model';

/**
 * Tables sans privilège propre, dont Dataverse contrôle l'accès sur une autre table. Aucune API ne le dit. Source :
 * « Privileges by message », https://learn.microsoft.com/previous-versions/dynamicscrm-2016/developers-guide/gg309553(v=crm.8)
 */
const MAIN_TABLE = new Map([
  ['opportunityproduct', 'opportunity'],
  ['quotedetail', 'quote'],
  ['salesorderdetail', 'salesorder'],
  ['invoicedetail', 'invoice'],
  ['productpricelevel', 'product'],
]);

/**
 * Lire une ligne demande « Lire » sur la table principale : documenté, et mesuré. Pour le reste, la même source dit :
 * écrire demande « Écrire », supprimer « Ajouter à », créer « Créer » et « Ajouter à ». Un rôle de lecture pourrait donc
 * supprimer des lignes : trop surprenant pour être affiché sans l'avoir mesuré.
 */
const MEASURED: readonly Action[] = ['Read'];

/** Rattache chaque table de lignes aux privilèges de sa table principale. */
export function withLineTables(entities: readonly EntityInfo[]): EntityInfo[] {
  const byName = new Map(entities.map((e) => [e.logicalName, e]));
  return entities.map((entity) => {
    const main = byName.get(MAIN_TABLE.get(entity.logicalName) ?? '');
    if (!main || entity.privileges.length > 0) return entity;
    return { ...entity, main, organizationOwned: main.organizationOwned, privileges: main.privileges };
  });
}

/** false : table de lignes, et action dont la règle n'est pas vérifiée. Ne pas la présenter comme un refus. */
export const isKnown = (target: Securable, action: Action): boolean => !target.main || MEASURED.includes(action);

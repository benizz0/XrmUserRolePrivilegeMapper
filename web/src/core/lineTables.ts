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
 * Droit contrôlé sur la table principale, pour les seules actions mesurées dans un vrai environnement : lire partout, le
 * reste sur les lignes de devis. Pour les autres tables, la source dit la même chose, mais un rôle de lecture qui supprime
 * des lignes est trop surprenant pour être affiché sans l'avoir mesuré. Créer n'y est pas : il faut « Créer » et
 * « Ajouter à », qui peuvent venir de deux rôles, donc aucun trait du graphe ne le dirait.
 */
const MEASURED: Partial<Record<Action, Action>> = { Read: 'Read' };
const MEASURED_ON = new Map<string, Partial<Record<Action, Action>>>([
  ['quote', { Read: 'Read', Write: 'Write', Delete: 'AppendTo' }],
]);

/** Rattache chaque table de lignes aux privilèges de sa table principale. */
export function withLineTables(entities: readonly EntityInfo[]): EntityInfo[] {
  const byName = new Map(entities.map((e) => [e.logicalName, e]));
  return entities.map((entity) => {
    const main = byName.get(MAIN_TABLE.get(entity.logicalName) ?? '');
    if (!main || entity.privileges.length > 0) return entity;
    return { ...entity, main, organizationOwned: main.organizationOwned, privileges: main.privileges };
  });
}

/**
 * Droit que Dataverse contrôle pour cette action. null : table de lignes, et action qui n'est pas mesurée ou qui demande
 * deux droits. Ne pas la présenter comme un refus.
 */
export function checkedAction({ main }: Securable, action: Action): Action | null {
  return main ? (MEASURED_ON.get(main.logicalName) ?? MEASURED)[action] ?? null : action;
}

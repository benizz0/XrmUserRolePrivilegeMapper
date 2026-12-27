import type { Action, EntityInfo, Securable, Verb } from './model';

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
 * Droit contrôlé sur la table principale. Documenté par la même source et mesuré en ligne sur les cinq tables, y compris
 * pour supprimer : un rôle de lecture qui a « Ajouter à » supprime des lignes, et « Supprimer » n'y sert à rien.
 * Créer n'y est pas, voir `rightsToCreate`. Les autres actions ne sont ni documentées ni mesurées.
 */
const CHECKED: Partial<Record<Action, Verb>> = { Read: 'Read', Write: 'Write', Delete: 'AppendTo' };

/**
 * Droits qu'il faut tous avoir sur la table principale pour créer une ligne. Ils peuvent venir de rôles différents : aucun
 * trait du graphe ne le dirait. Pour un produit, « Écrire » et « Ajouter » ne sont pas documentés, mais Dataverse les
 * réclame ; « Ajouter » pas à chaque fois, sans que la condition soit connue.
 */
export const rightsToCreate = (main: EntityInfo): readonly Verb[] =>
  main.logicalName === 'product' ? ['Create', 'Write', 'Append', 'AppendTo'] : ['Create', 'AppendTo'];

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
 * Droit que Dataverse contrôle pour cette action. null : table de lignes, et action qui demande plusieurs droits ou dont
 * la règle n'est pas vérifiée. Ne pas la présenter comme un refus.
 */
export function checkedAction({ main }: Securable, action: Action): Action | null {
  return main ? CHECKED[action] ?? null : action;
}

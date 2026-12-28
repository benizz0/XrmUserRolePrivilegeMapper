# User Role Privilege Mapper

An XrmToolBox tool that shows as a graph who can access which Dataverse / Dynamics 365 entities, and why.

It is meant for auditing security roles, and it is read-only: it shows the rights in place, but never changes a role, a team or a
record.

- **The whole graph**: users, teams, roles and entities, grouped by business unit, with the scope of each right.
- **Where an access comes from**: choose a person or an entity, then an action. Every path is shown: direct role, role received
  from a team, hierarchy security. The one that prevails is highlighted.
- **Miscellaneous privileges**: rights without a table, such as exporting to Excel or reading the audit.
- **Surveys** to save and replay, created from an app, a sitemap or a solution of the environment.
- **Exports**: PNG image, PlantUML, Mermaid, Graphviz DOT or GraphML.
- **In English or French.**

> **Status**: first version. Queries and access calculation were compared with a Dataverse test environment: roles, teams,
> business units and hierarchy by manager match. Still to be checked in real conditions: the plugin in XrmToolBox, on-premises
> environments, hierarchy by position.

## Install

Requires XrmToolBox 1.2026.9.78 or later, and the Microsoft Edge WebView2 runtime. Works with Dynamics 365 / Dataverse 8.2 or
later, online and on-premises.

This package is an XrmToolBox tool, not a library: do not add it to a project.

1. In XrmToolBox, open **Tool Library** and look for **User Role Privilege Mapper**.
2. If it is not listed there, close XrmToolBox, copy `UserRolePrivilegeMapper.dll` from the
   [releases](https://github.com/benizz0/XrmUserRolePrivilegeMapper/releases) to `%AppData%\MscrmTools\XrmToolBox\Plugins`, then
   open it again.

The tool reads with the rights of the signed-in person. For a complete result, that person must be able to read users, teams,
business units, roles and customizations across the whole organization.

## First survey

1. **From an app**: choose the app, uncheck the entities that are not of interest, then **Add to the survey**. **From a sitemap**
   and **From a solution** work the same way.
2. Refine in the tabs: a few entities, a team or a business unit.
3. **Show the graph**, then click a person, a role, an entity or a privilege to open its details panel.
4. In the panel, choose a cell of the table: only the paths that give this access remain.
5. **Save** to find the survey again, or **Export as JSON** to replay it elsewhere.

A graph reads well up to about ten entities. For a precise question (“who can delete an account?”), a single one is enough.

## Where the data goes

The tool only reads Dataverse and sends nothing elsewhere. Surveys are JSON files in
`Settings\UserRolePrivilegeMapper\Surveys`, in the XrmToolBox folder.

**A survey contains names, logins, and the URL and GUID of the environment; an exported graph contains names and the rights of
each person.** Do not publish them or attach them to an issue.

## Main limitations

- Record sharing and column-level security are not taken into account.
- Administrative access mode: the access shown is too wide, and the details panel of the person says so.
- Teams linked to an Entra ID group: Dataverse only adds a member when they sign in. The others do not appear.
- Dynamics 8.2 does not tell whether a team role also applies to the member: the “user” scope received from a team is limited
  there to the records of the team, and the tool says so.

## Links

- [Full documentation](https://github.com/benizz0/XrmUserRolePrivilegeMapper/blob/main/README.md), also
  [in French](https://github.com/benizz0/XrmUserRolePrivilegeMapper/blob/main/README.fr.md)
- [Versions](https://github.com/benizz0/XrmUserRolePrivilegeMapper/blob/main/CHANGELOG.md), in French
- [Report a problem](https://github.com/benizz0/XrmUserRolePrivilegeMapper/issues)

MIT license.

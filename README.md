# User Role Privilege Mapper

[FR](README.fr.md) - **EN**

[![CI](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/ci.yml/badge.svg)](https://github.com/benizz0/XrmUserRolePrivilegeMapper/actions/workflows/ci.yml)

Shows as a graph who can access which Dataverse / Dynamics 365 entities, and why.

The tool is meant for auditing security roles, and it is read-only: it shows the rights in place, but never changes a role, a
team or a record. Whatever it reveals is then fixed in Dynamics, as usual.

The same interface runs in XrmToolBox and in Dynamics (web resource), online and on-premises.

![Graph screen: users, teams, roles, entities and miscellaneous privileges, joined by lines that get thicker as the scope gets wider. One user is selected: their paths stand out, and the details panel gives their rights on each entity](docs/graph.en.png)

*Made-up environment, whose base language is French: all the people and teams in this image are invented.*

- **The whole graph**: users, teams, roles and entities, grouped by business unit, with the scope of each right.
- **Where an access comes from**: choose a person or an entity, then an action. Every path is shown: direct role, role
  received from a team, hierarchy security. The one that prevails is highlighted.
- **Miscellaneous privileges**: rights without a table, such as exporting to Excel or reading the audit.
- **Surveys** to save and replay, created from an app, a sitemap or a solution.
- **Exports**: PNG image, PlantUML, Mermaid, Graphviz DOT or GraphML.
- **In English or French.**

> **Status**: first version. Queries and access calculation were compared with a Dataverse test environment: roles, teams,
> business units and hierarchy by manager match. Managed solution imported online: the application and the configuration page
> open the tool.
> Still to be checked in real conditions: the plugin in XrmToolBox, the on-premises solutions (8.2 and 9.1), hierarchy by
> position.

**Contents**: [Install](#install) · [First survey](#first-survey) · [Read the graph](#read-the-graph) ·
[Going further](#going-further) · [Where the data goes](#where-the-data-goes) · [Limitations](#limitations) ·
[Develop](#develop)

## Install

The files are in the [releases](https://github.com/benizz0/XrmUserRolePrivilegeMapper/releases): the plugin DLL and one managed
solution per Dynamics version. Before the first release, or for an unmanaged solution, build them (see [Develop](#develop)).

The tool reads with the rights of the signed-in person. For a complete result, that person must be able to read users, teams,
business units, roles and customizations across the whole organization.

### In XrmToolBox

Requires XrmToolBox 1.2026.9.78 or later, and the Microsoft Edge WebView2 runtime.

- Once the tool is listed in the XrmToolBox store, install it from **Tool Library**.
- Otherwise, close XrmToolBox, copy `UserRolePrivilegeMapper.dll` to `%AppData%\MscrmTools\XrmToolBox\Plugins`, then open it
  again.

### In Dynamics

Requires Dynamics 365 / Dataverse 8.2 or later, and an up-to-date browser (Edge, Chrome, Firefox). Not Internet Explorer 11.

Import the zip that matches the version:

| Environment | Zip to use | Contains the application |
|---|---|---|
| Online (Dataverse) | `…_crm92_managed.zip` | Yes |
| On-premises 9.1 | `…_crm91_managed.zip` | Yes |
| On-premises 8.2 or 9.0 | `…_crm82_managed.zip` | No |

Without the `_managed` suffix, the solution is unmanaged: only for a development environment. The interface is the same in every
zip. Dynamics refuses a solution made for a version newer than its own.

Three ways to open the tool:

- **The “User Role Privilege Mapper” application**, in the list of apps (“Cartographie des accès” in French).
- **The solution itself**: Settings > Solutions, open the solution, then “Configuration”. This is the way to use in the legacy
  web client, 8.2 included.
- **The address** `<organization>/WebResources/bnz_/accessmapper/index.html`, or this web resource added to the sitemap of an app.

The application is given by default to the System Administrator and System Customizer roles. To open it to another role, add that
role in “Manage Roles” of the application; the role must also be able to read model-driven apps and web resources. Seeing the
application gives no right on the data.

## First survey

1. **From an app**: choose the app. The tool suggests its entities and those reached by its forms, views and dependencies, with
   the reason for each one. Uncheck what is not of interest, then **Add to the survey**. **From a sitemap** and **From a
   solution** work the same way.
2. Refine in the tabs: a few entities, a team or a business unit. Each tab has its own mode: “Include only the chosen ones” or
   “Exclude the chosen ones”. With nothing chosen, everything is kept, except for miscellaneous privileges, where nothing is.
3. **Show the graph**, then click a person, a role, an entity or a privilege to open its details panel.
4. In the panel, choose a cell of the table: only the paths that give this access remain.
5. **Save** to find the survey again, or **Export as JSON** to replay it elsewhere.

A graph reads well up to about ten entities. For a precise question (“who can delete an account?”), a single one is enough.

## Read the graph

- **Thick, dark line**: wide scope. From thinnest to thickest: user, business unit, business unit and children, organization.
- **Double border**: several people with identical access. Unchecking “Group identical access” separates them.
- **Dashes, to the left of people**: hierarchy security, from the manager to the people whose records they can see.
- **Dots, to the right of entities**: related entities. This is not an access.
- **Dashed border**: line table, whose rights come from its main table.
- **Hidden path**: a filter changes the display, never the calculation. If a role left out or a hidden team also gives the
  access, the details panel says so.

Drag the left edge of the details panel to change its width; with the keyboard, left and right arrows, Home and End.

### Graph options

Above the graph: the ☰ button, the search box and the legend. The button opens the options panel on the left. Options stay in
place as long as the survey is open, even when going through the filters; they are not saved with it.

- **Action**: choosing one or more keeps only the lines that give at least one of them. The line takes the widest scope; the
  tooltip gives the scope of each action. Nothing chosen means “All”. Exports follow.
- **Entities**: “Grouped as in Dynamics” follows the categories of the role editor. “Grouped by sitemap” follows its areas and
  groups, when the survey comes from an app or a sitemap. An entity missing from the navigation then joins the group of the main
  entity it is linked to: quote lines go with the quote. Linked to different groups, it stays “Outside the sitemap”.
- **Keep related entities close**: places a quote and its lines, or an opportunity and its closing, side by side.
- **Spacious view**: spreads each column over the height of the tallest one, for less crowded lines. The PNG image follows.
- **Layout**: two sliders set the space between columns and the number of items in height before a column wraps. With groups, a
  column can exceed this number: each group keeps at least one row. The PNG image follows, text formats only keep the order.
- **Export the graph**, at the very bottom: the export follows the filters, grouping and order shown. Mermaid places the items
  itself: it is the only one that can depart from this order.

## Going further

### Tune a survey

- **Choosing from a view**: in the users and teams tabs, a Dynamics view, system or personal, narrows the list. “Choose the N
  found” takes its whole result.
- **Application users**: a checkbox hides from the list the names that start with “#”. A chosen user who is hidden, or missing
  from the graph because the “Application users” option is off, is reported.
- **Without teams**: the “Do not show teams in the graph” option, saved with the survey, removes their column and the roles
  received from them. A person without a direct role is no longer drawn; they are still counted below the graph.
- **Order in the graph**: “Manual” sets the place of the chosen items.
- **Links between entities**: the tab removes a default link or adds one. **Import relationships** suggests the parental
  relationships of the environment, custom tables included, between the entities kept by the survey. A link changes no access.

### Move between environments

The list shows the surveys of the connected environment, recognized by its organization GUID. The others are in the “Other
environments” section: “Copy to this environment” creates a separate survey, without touching the original one. A JSON file
imported from elsewhere is copied the same way. Items are matched by name, and missing ones are reported. The GUID of an
environment is assumed to be unique: the administrator has to make sure of it.

### Refresh

**Refresh** reads again what the screen shows, without reopening the tool, and gives the time of the last read:

- the list reads the saved surveys again;
- the filters read the items offered and the views again;
- the graph reads roles, teams, users and privileges again.

The unsaved survey, the selected item and the options stay. If it fails, the display is kept, with a message.

### Change the language

Under **Languages**, on the main menu:

- **Interface language**: at first, the one set in Dynamics, or the Windows one in XrmToolBox, and English for any other
  language. The choice is remembered. Exports follow the same language.
- **Language of names from the environment**: shows tables and sitemap titles in one of the languages enabled in the environment.
  At first, the language of the signed-in person. Without a translation, the base language is used, then the logical name.

## Where the data goes

The tool only reads Dataverse and sends nothing elsewhere. A survey is a JSON file, in the same format everywhere:

- XrmToolBox: `Settings\UserRolePrivilegeMapper\Surveys`, one file per survey;
- Dynamics: internal storage of the browser;
- export and import are possible in both cases.

The language choice is kept in the same place: `Settings\UserRolePrivilegeMapper\language.txt`, or the browser.

**A survey contains names, logins, and the URL and GUID of the environment; an exported graph contains names and the rights of
each person.** Do not publish them, attach them to an issue or add them to this repository.

## Limitations

### Access calculation

- Record sharing and column-level security: not taken into account.
- Administrative access mode: Dataverse removes business data without publishing the list of tables. The access shown is then too
  wide; the details panel of the person says so.
- Microsoft support account: reduced to reading, but Dataverse also narrows the scope of some reads.
- Tables removed from hierarchy security: no documented attribute lists them, they are treated as active.
- Teams linked to an Entra ID group: Dataverse only adds a member when they sign in. The others do not appear.
- Line tables (products of an opportunity, a quote, an order or an invoice, price list items): they have no privilege of their
  own, so the tool reads those of the main table. Deleting a line requires “Append to” there, not “Delete”: a read role that has
  “Append to” can therefore delete lines. Creating is marked “?”, because it takes several rights, which can come from different
  roles. Other tables without privileges do not appear.
- Dynamics 8.2: no longer supported by Microsoft since January 2026. It does not tell whether a team role also applies to the
  member: the “user” scope received from a team is limited there to the records of the team, and the tool says so.

### Interface

- Miscellaneous privileges: Dataverse does not publish their label. The most common ones have a name in the interface language,
  the others a name derived from their technical name, which is always shown next to it.
- Refreshing the graph does not read tables again: a table that was added or renamed appears when refreshing from the filters.
- An item that was chosen, then deleted in Dynamics, leaves the open survey on refresh, with a message. If it was the only one of
  its tab, that tab no longer filters anything.
- Both languages are chosen on the main menu, not in an open survey: save before going back to it.
- The language of names only changes tables and sitemap titles, and goes back to that of the person each time the tool opens.
  Names of views, forms and apps stay in the language in which Dataverse gives them; roles, teams and business units have only
  one name.
- Views: they are only used to choose. The survey keeps the chosen people and teams, not the view: it does not follow its
  changes. A view such as “my teams” depends on the signed-in person. A view limited to its first rows (`top`) returns here
  everything its filters accept. A few system views computed by Dynamics, such as “Users without assigned security roles”, have no
  readable query and are not offered.
- The “Hide users whose name starts with “#”” checkbox follows the name, not the nature of the account: several Microsoft
  application accounts have no “#” and stay in the list. It is not kept in the survey.
- If WebView2 does not start in XrmToolBox, the message only exists in French and English.

## Develop

Requires Node.js 20.19+ or 22.12+, and Visual Studio or the .NET SDK with support for `.slnx` files. The plugin and its tests
build on Windows; the interface, anywhere.

The interface can be worked on alone, on a made-up environment, without Dynamics or XrmToolBox:

```powershell
npm --prefix web ci
npm --prefix web run dev
```

### Scripts

| Script | Role |
|---|---|
| `scripts\Invoke-Checks.ps1` | All the CI checks, locally. Run it before a pull request. |
| `scripts\Build-Solution.ps1 -All` | Dynamics solutions for every target version, unmanaged and managed, in `solution\bin`. |
| `scripts\Build-Solution.ps1 -Target 8.2` | Only those of one version: 8.2, 9.1 or 9.2. |
| `scripts\Build-Package.ps1` | NuGet package of the plugin already built in Release, in `UserRolePrivilegeMapper\bin\Package`. Publishes nothing. |
| `scripts\Install-Plugin.ps1` | Builds the plugin and copies it to XrmToolBox, which must be closed. |
| `scripts\Set-Version.ps1 1.2.0` | Changes the version of the plugin, the solution and the interface. |

If Windows refuses to run them: `powershell -ExecutionPolicy Bypass -File scripts\Invoke-Checks.ps1`.

To build the plugin alone, interface included: `dotnet build UserRolePrivilegeMapper.slnx -c Release`.

### Tests

| Folder | Covers | Command |
|---|---|---|
| `web/tests/` | Security rules, surveys, graph, exports, data access, journeys through the interface | `npm --prefix web test` |
| `UserRolePrivilegeMapper.Tests/` | Relay to `IOrganizationService`, survey files, metadata read by XrmToolBox | `dotnet test UserRolePrivilegeMapper.Tests` |

No test contacts a real environment. The drawing of the graph and the WebView2 window are not covered: check them on screen.

The [CI](.github/workflows/ci.yml) runs these checks on every pull request and every push to `main`. It also builds the solutions
and the NuGet package, without keeping anything.

### Release a version

1. In [CHANGELOG.md](CHANGELOG.md), in French, write the `## [x.y.z]` section and merge it into `main`. Without it, GitHub
   generates the notes.
2. Actions > **Release** > **Run workflow**, on `main`, with version `x.y.z`. Do not change it by hand beforehand: the workflow
   takes care of it.
3. Check “Publier sur NuGet” (publish on NuGet) to also put the plugin on nuget.org and in GitHub Packages. **A package published
   on nuget.org is public and cannot be deleted.**

The workflow tests and builds everything, commits the version, creates the tag, then the release. If the “Paquet NuGet” job
fails, run it again alone with **Re-run failed jobs**. A version released without the box checked can no longer go to NuGet:
release another one.

Before the first publication on NuGet:

- On nuget.org, add a [trusted publishing](https://learn.microsoft.com/nuget/nuget-org/trusted-publishing) policy for this
  repository and the `release.yml` file.
- In the GitHub repository, create the `NUGET_USER` Actions variable with the nuget.org profile name.

The repository must stay public: the workflow refuses the box if the project page is not.

After this publication, register `Bnz.XrmUserRolePrivilegeMapper` in the XrmToolBox
[tool store](https://www.xrmtoolbox.com/plugins/new/).

### Add a language

All the texts of a language are in one file, named after its LCID as in Dynamics: `web/src/labels/label.1036.ts` for French. To
add one:

1. Copy `label.1036.ts` under the new LCID, for example `label.1031.ts` for German.
2. Change `LOCALE` and `name` in it, then translate the texts. A missing text makes `npm --prefix web run typecheck` fail, and a
   forgotten `LOCALE` makes `npm --prefix web test` fail.

Nothing else to change: the language appears in the list, and all its regional variants get it. The Dynamics solution and
application also get it at the next build.

### Repository layout

| Folder | Role |
|---|---|
| `web/` | Interface and access calculation (TypeScript), built into a single HTML file. |
| `UserRolePrivilegeMapper/` | XrmToolBox plugin: shows the interface in WebView2 and relays to `IOrganizationService`. |
| `UserRolePrivilegeMapper.Tests/` | Plugin tests. |
| `solution/` | Templates of the Dynamics solution and target versions. |
| `scripts/` | Build, package, installation, version, release and checks. |

Architecture rules, security model and known pitfalls: [AGENTS.md](AGENTS.md), in French.

## License

MIT: [LICENSE](LICENSE).

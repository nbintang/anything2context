# Dashboard server architecture

`packages/server/src/index.ts` still exports `createApp`, `startUiServer`, and `dashboardAccess`. `app.ts` builds the app and installs authentication before API routes and static UI handlers. `server.ts` checks startup access settings and starts the listener.

```text
packages/server/
├── src/
│   ├── index.ts
│   ├── app.ts
│   ├── server.ts
│   ├── auth/
│   │   ├── index.ts
│   │   ├── access.ts
│   │   ├── actions.ts
│   │   ├── middleware.ts
│   │   ├── routes.ts
│   │   └── sessions.ts
│   ├── routes/
│   │   ├── ai.ts
│   │   ├── backup.ts
│   │   ├── collections.ts
│   │   ├── context.ts
│   │   ├── projects.ts
│   │   ├── project-skills.ts
│   │   ├── settings.ts
│   │   └── managed-skills/
│   │       ├── index.ts
│   │       ├── agent-sources.ts
│   │       ├── discover.ts
│   │       ├── import-export.ts
│   │       ├── library.ts
│   │       ├── project-skills.ts
│   │       ├── trash.ts
│   │       └── validation.ts
│   ├── services/
│   │   ├── index.ts
│   │   ├── agent-sources.ts
│   │   ├── ai-provider.ts
│   │   ├── context.ts
│   │   ├── diff.ts
│   │   ├── enhancement.ts
│   │   ├── projects.ts
│   │   ├── project-skills.ts
│   │   ├── skill-import.ts
│   │   └── skill-inventory.ts
│   └── shared/
│       ├── http.ts
│       └── project-request.ts
└── test/
    └── application-services.test.ts  # alongside the existing suites
```

## Dependency boundaries

The dashboard UI sends HTTP requests to routes. Routes parse transport inputs, call a service or an existing storage operation, and produce the HTTP response. Services accept application data and depend on storage and core. Auth owns Host and Origin enforcement, proxy rules, cookies, sessions, and credential actions. Files on disk remain the source of truth.

A future MCP or CLI adapter can import `@anything2context/server/services` and call the same operations directly. The service entrypoint has no Hono, listener, or dashboard auth dependency. Adapters must authorize the caller and enforce project boundaries before returning content. The dashboard keeps enhancement approvals, import reviews, scans, and inventory snapshots scoped to its app instance. One managed skills router shares its registry package cache, Agent Sources library, and inventory across its route modules.

## File changes

- **Modified** `src/index.ts` and `package.json`. The latter exposes the workspace services entrypoint.
- **Moved** `src/backup-routes.ts` to `src/routes/backup.ts` and `src/collection-routes.ts` to `src/routes/collections.ts`.
- **Replaced** `src/dashboard-auth.ts` with `src/auth/` and `src/managed-skill-routes.ts` with `src/routes/managed-skills/` plus the associated services.
- **Created** the remaining source files shown in the tree, `test/application-services.test.ts`, this module map, and `.changeset/modular-dashboard-server.md` at the workspace root. Updated `docs/03-architecture.md`.
- **Updated** `packages/ui/test/workspace.e2e.ts` to exercise the existing activation filter, unsaved edits, active project persistence, and ZIP import from Overview.

## Function map

| Previous owner            | Previous functions or workflow                                                                           | New owner                                                                                                              |
| ------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `index.ts`                | `createApp`, static UI fallback, API error mapping                                                       | `app.ts`                                                                                                               |
| `index.ts`                | `startUiServer`                                                                                          | `server.ts`                                                                                                            |
| `index.ts`                | `projectSelection`, `selection`, `selectedRecord`, `selectedProject`                                     | `shared/project-request.ts` adapts request queries to `services/projects.ts#resolveProject`                            |
| `index.ts`                | `activeProjectFile`, active project updates, directory listing, resolved Context, workspace overview     | `services/projects.ts`                                                                                                 |
| `index.ts`                | `contextTarget`, `getStore`, `recordContextWrite`, Context mutations and activity logging                | `services/context.ts`                                                                                                  |
| `index.ts`                | `getPath`, `preview`, `settingsSection`                                                                  | `shared/http.ts`, `services/diff.ts`, `routes/settings.ts`                                                             |
| `index.ts`                | `aiConfig`, `aiAccessError`, `matchingCredential`, `aiCredentials`, model listing and credential updates | `services/ai-provider.ts`                                                                                              |
| `index.ts`                | `expireAi`, `prepareAi`, proposal approval, generation, cancellation, and apply                          | `services/enhancement.ts`                                                                                              |
| `index.ts`                | Project skill ZIP import, copy, activation, consolidation, and activity logging                          | `services/project-skills.ts`                                                                                           |
| `managed-skill-routes.ts` | `managedSkillRoutes`, `bad`, `organization`                                                              | `routes/managed-skills/index.ts`, `validation.ts`, `library.ts` within that route directory                            |
| `managed-skill-routes.ts` | `indexInventory`, inventory-page lookup, `projectInventory`, `selectedProjectPaths`                      | `services/skill-inventory.ts`                                                                                          |
| `managed-skill-routes.ts` | Agent Sources scan and in-flight deduplication                                                           | `services/agent-sources.ts`                                                                                            |
| `managed-skill-routes.ts` | `discard`, import preview and apply, import expiry and busy state                                        | `services/skill-import.ts`                                                                                             |
| `dashboard-auth.ts`       | `dashboardAccess`, `address`, host and origin policy                                                     | `auth/access.ts`                                                                                                       |
| `dashboard-auth.ts`       | `configureDashboardAuth`, `peer`, `client`                                                               | `auth/index.ts` and `auth/middleware.ts`                                                                               |
| `dashboard-auth.ts`       | `startSession`, `clearSession`, cooldown and credential actions                                          | `auth/sessions.ts` controls sessions, `auth/routes.ts` controls cookies, and `auth/actions.ts` runs credential actions |
| `backup-routes.ts`        | `backupRoutes`, `restore`                                                                                | `routes/backup.ts`                                                                                                     |
| `collection-routes.ts`    | `collectionRoutes`, `store`                                                                              | `routes/collections.ts`                                                                                                |

## Endpoint map

Paths in the managed skills rows are relative to `/api/managed-skills`. Other paths are absolute.

| Route file                                | Methods and paths                                                                                                                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth/routes.ts`                          | GET `/api/auth/status`<br>POST `/api/auth/logout`, `/api/auth/:action` for setup, login, password, settings, and revoke                                                                                                                                                                                                                                                 |
| `routes/projects.ts`                      | GET `/api/project-directories`, `/api/project-records`, `/api/projects`, `/api/resolved`, `/api/skills`, `/api/templates`, `/api/overview`<br>GET/PUT `/api/active-project`, `/api/profile`<br>POST `/api/project-records`, `/api/project-records/inspect`, `/api/projects`, `/api/projects/import`, `/api/projects/archive`<br>PATCH/DELETE `/api/project-records/:id` |
| `routes/context.ts`                       | GET/POST `/api/contexts`<br>GET/POST/PUT/PATCH/DELETE `/api/context`<br>POST/PATCH/DELETE `/api/context-folders`<br>POST/PUT `/api/context/move`<br>POST `/api/context/duplicate`                                                                                                                                                                                       |
| `routes/project-skills.ts`                | GET/PUT `/api/projects/skill-sources`<br>POST `/api/projects/skill-sources/preview`<br>GET/POST `/api/projects/skills`<br>POST `/api/projects/skills/import`, `/api/projects/skill/copy`<br>GET/POST/PUT `/api/projects/skill`<br>POST/PUT `/api/projects/skill/package`, `/api/projects/skill/resource`<br>PUT `/api/projects/skill/activation`                        |
| `routes/settings.ts`                      | GET/PUT `/api/settings`<br>GET/POST/PUT `/api/settings/form`                                                                                                                                                                                                                                                                                                            |
| `routes/ai.ts`                            | POST `/api/ai/models`, `/api/ai/editor/preflight`<br>POST/DELETE `/api/ai/proposal/:token`<br>GET/PUT/DELETE `/api/ai/history`<br>GET `/api/ai/settings`<br>PUT/DELETE `/api/ai/credential`                                                                                                                                                                                |
| `routes/backup.ts`                        | POST `/api/backup`, `/api/restore/inspect`<br>POST/PUT `/api/restore`                                                                                                                                                                                                                                                                                                   |
| `routes/managed-skills/discover.ts`       | GET `/discover`, `/discover/status`, `/discover/package`<br>POST `/discover/sync`                                                                                                                                                                                                                                                                                       |
| `routes/managed-skills/library.ts`        | GET/POST the base path<br>GET/POST/PUT `/package`<br>POST `/inventory-page`<br>PUT `/organization`                                                                                                                                                                                                                                                                      |
| `routes/managed-skills/project-skills.ts` | GET `/project-inventory`, `/configured-preview`                                                                                                                                                                                                                                                                                                                         |
| `routes/managed-skills/agent-sources.ts`  | POST `/agent-sources/scan`, `/agent-sources/configuration`<br>GET `/agent-sources/package`                                                                                                                                                                                                                                                                              |
| `routes/managed-skills/trash.ts`          | GET `/trash`<br>POST/PUT `/action` for package and trash operations                                                                                                                                                                                                                                                                                                     |
| `routes/managed-skills/import-export.ts`  | POST `/export`<br>POST/PUT/DELETE `/import`                                                                                                                                                                                                                                                                                                                             |
| `app.ts`                                  | GET `/` and HTML navigation fallback<br>static assets under `/assets/*`                                                                                                                                                                                                                                                                                                 |

The collection module defines GET and PUT `/collections` relative to a mount point. It was already unmounted and remains outside the dashboard API.

## Remaining technical debt

- Enhancement generation and apply still share one sizable service because both depend on the same approval state and source revision.
- Sessions, import reviews, enhancement approvals, and inventory snapshots live in process memory. A separate process creates its own review state.
- The current MCP server has its own response shaping and privacy policy. Reuse of these application services can be added when an MCP tool needs the same operations.

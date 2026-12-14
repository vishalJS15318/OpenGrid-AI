# OpenGrid-AI

Open-source AI-assisted DataGrid monorepo with separate JavaScript/React and PHP/Laravel packages.

## Packages
- `@opengrid-ai/core` — framework-independent JavaScript core
- `@opengrid-ai/react` — React DataGrid and EnterpriseGrid components
- `opengrid-ai/core-php` — standalone PHP library
- `opengrid-ai/laravel` — Laravel service-provider and route adapter

## Runnable examples

See [examples/README.md](examples/README.md) for setup and run commands. The repository includes a browser-based HTML demo gallery, a React/Vite app, a standalone PHP example, and Laravel integration instructions.

Server-side column filtering examples (Node.js, core PHP, Laravel, React, Angular/AngularJS and Next.js) live in [examples/server-side](examples/server-side/README.md). They accept the same MUI-DataGrid-style `filters` payload as the React filter panel.

Quick start for HTML demos:

```bash
npm install
npm run examples
```

Open http://localhost:4173.

## Current capabilities

Sorting, global search plus MUI-DataGrid-style column filters (field/operator/value with AND/OR, client or server side), pagination, row selection, CSV export, restricted arithmetic formulas with column dependencies, grouping/pivot helpers, edit history/undo/redo, basic React virtualization, column pin/resize controls, XLSX adapter (SheetJS injected), basic role checks and audit callbacks.

AI formula examples use mock data until an application connects its own secured provider endpoint. Production database pagination, complete Laravel policies/tenant scoping, durable audit persistence, full spreadsheet compatibility and broad accessibility/performance/security testing require host-application integration and further hardening. See [Enterprise roadmap](docs/ENTERPRISE-ROADMAP.md).

MIT license.

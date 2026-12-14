# @opengrid-ai/react

React 18+ components: `DataGrid`, `EnterpriseGrid`, `FilterPanel`, `AIFormulaAssistant`, and `XlsxToolbar`.

Install `@opengrid-ai/react @opengrid-ai/core react react-dom`. Import `@opengrid-ai/react/styles.css`.

Both grids include a global search box and an MUI-DataGrid-style filter panel: a `Filters` toolbar button plus a funnel button in each column header. The panel edits `{ items: [{ field, operator, value }], logicOperator: 'and' | 'or' }`; use `defaultFilters` for an uncontrolled panel or `filters` + `onFiltersChange` to control it. `EnterpriseGrid` in `serverMode` forwards the same `filters` and `logicOperator` to your `fetchPage` callback.

For XLSX import/export, install SheetJS (`xlsx`) in your app and pass its module as `XLSX` to `XlsxToolbar`. The library does not bundle a parser. AI assistant calls your own authenticated server endpoint; keep provider secrets on the server. `EnterpriseGrid` offers a virtualized viewport for supplied rows, inline editing on double-click, undo/redo, column pin/resize controls and grouping. Its `serverMode` uses a caller-provided `fetchPage`; application code must enforce authorization, cursor/page correctness and server-side filter validation.

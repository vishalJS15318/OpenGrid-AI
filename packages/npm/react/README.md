# @opengrid-ai/react

React 18+ components: `DataGrid`, `EnterpriseGrid`, `AIFormulaAssistant`, and `XlsxToolbar`.

Install `@opengrid-ai/react @opengrid-ai/core react react-dom`. Import `@opengrid-ai/react/styles.css`.

For XLSX import/export, install SheetJS (`xlsx`) in your app and pass its module as `XLSX` to `XlsxToolbar`. The library does not bundle a parser. AI assistant calls your own authenticated server endpoint; keep provider secrets on the server. `EnterpriseGrid` offers a virtualized viewport for supplied rows, inline editing on double-click, undo/redo, column pin/resize controls and grouping. Its `serverMode` uses a caller-provided `fetchPage`; application code must enforce authorization and cursor/page correctness.

# Runnable examples

Run `npm install`, then `npm run examples` and open http://localhost:4173. Do not open HTML files with file:// because ES modules require HTTP.

HTML gallery: basic grid (search/sort/pagination/selection/CSV), formulas, grouping/pivot, edit/undo/redo, virtual window (100k logical rows), AI formula validation (mock response), XLSX import/export (SheetJS CDN), RBAC demo.

React: `npm run dev --workspace=@opengrid-ai/example-react` and open the Vite URL. Demonstrates DataGrid, EnterpriseGrid and AIFormulaAssistant with a mock endpoint.

Core PHP: `php -S 127.0.0.1:8080 -t examples/php`, open http://127.0.0.1:8080. The PHP page calls its JSON endpoint backed by packages/php/core.

Laravel: see laravel/README.md. It explains local Composer path repositories, provider registration, config publishing and the required tenant-scoped query integration.

AI demos are mock-only. Configure a secured server endpoint for real AI; never expose provider API keys in browser code. XLSX demo needs internet for SheetJS CDN. Examples are for development and are not production security configurations.

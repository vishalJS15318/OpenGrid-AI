# Enterprise features — implementation status

## Implemented in the current source
- Restricted arithmetic formulas with column references; dependency ordering and circular-reference detection for calculated columns.
- Grouping and pivot aggregation helpers (`groupRows`, `pivotRows`).
- Editable row store with bounded undo/redo history and audit callback.
- React EnterpriseGrid: virtual row window, inline cell edits, undo/redo, column pinning/resizing controls and optional caller-driven page loading.
- XLSX import/export adapter using an injected SheetJS module, plus React toolbar.
- AI formula response validation against allowed column names and a provider-neutral server endpoint contract.
- Basic role/permission checks in JS and PHP plus callback-based PHP audit sink.

## Still requires application integration / production hardening
- AI model provider endpoint implementation, API key storage, rate limiting, prompt policy and human approval. No model is bundled.
- Real database-backed server-side virtualization, stable sorting/cursors, cancellation and tenant scoping; current React server mode appends caller-provided pages.
- Durable audit storage, retention, tamper controls and complete audit coverage.
- Full Laravel policy/Gate integration for each model and column; host app must implement row/tenant authorization.
- XLSX parser is optional SheetJS injection; validate file size, formulas, macros and untrusted workbook content in the host application.
- Formula functions, date/text functions, dependency invalidation at scale, cell-level errors and spreadsheet compatibility.
- Full pivot UI configuration, column reorder/visibility persistence, keyboard accessibility, clipboard, fill handle, collaborative editing and performance/security test suites.

These packages are an MVP toolkit, not a drop-in MUI X Premium replacement. Review and test in the target application before production use.

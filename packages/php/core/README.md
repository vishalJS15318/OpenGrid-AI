# OpenGrid-AI Core PHP

Standalone Composer library; no Laravel dependency. Install `composer require opengrid-ai/core-php` (PHP 8.1+).

`OpenGridAI\\Core\\Grid` provides row processing, safe CSV and restricted arithmetic formula evaluation. `Grid::process()` also accepts an MUI-style `filters` payload (`[{ field, operator, value }]` plus `logic`/`logicOperator`) and matches it in memory; `Grid::normalizeFilters()` parses the same shape for custom endpoints. `SqlGridRepository` compiles the filters into bound SQL parameters using its column allow-list. `AccessPolicy` supplies role/permission checks; `AuditLogger` forwards structured events to a callback. Persist audit events and enforce tenant/row-level authorization in your application.

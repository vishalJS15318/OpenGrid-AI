# opengrid-ai/laravel

Laravel adapter for OpenGrid-AI. It exposes a tenant-scoped, policy-protected
grid API and a hash-chained audit log, using the same `OpenGridAI\Core` classes
as the JavaScript package so roles and aggregates behave identically on both
sides.

## Install

```bash
composer require opengrid-ai/laravel
```

The service provider is auto-discovered. Publish what you need:

```bash
php artisan vendor:publish --tag=opengrid-ai-config
php artisan vendor:publish --tag=opengrid-ai-migrations
php artisan migrate
```

`config/opengrid-ai.php` holds the row model, column allow-lists, page sizes,
tenant column names, gate abilities and the audit connection.

## Tenant isolation

Add the trait to the model you expose:

```php
use OpenGridAI\Laravel\Concerns\BelongsToTenant;

final class OrderLine extends Model
{
    use BelongsToTenant;
}
```

The global scope filters every query by
`config('opengrid-ai.tenant_column')`, resolved from the authenticated user's
`config('opengrid-ai.tenant_attribute')` attribute (or from the
`opengrid.tenant` container binding). Creating a row without a resolved tenant
throws instead of writing a row no one owns. `withoutTenantScope()` exists for
trusted admin tooling only; never call it from a request handler that accepts
user input.

Route protection:

```php
Route::middleware(['api', 'auth:sanctum', 'opengrid.tenant'])->group(...);
```

`ResolveTenant` aborts with 401 when there is no authenticated user and 403 when
the account has no tenant. The routes shipped in this package already include
it.

## Authorization

Gates named `opengrid.read`, `opengrid.create`, `opengrid.update`,
`opengrid.delete`, `opengrid.export` and `opengrid.audit` are registered from
`OpenGridAI\Core\AccessPolicy`. The default roles are:

| Role | Allowed |
| --- | --- |
| `admin` | read, create, update, delete, export, audit |
| `editor` | read, create, update, export |
| `viewer` | read |

Resolve a user into a principal with `role`, `roles`, Spatie's
`getRoleNames()`, or an explicit `permissions` array. For anything else set
`opengrid-ai.principal_resolver` to a callable.

`OpenGridAI\Laravel\Policies\GridPolicy` adds per-row checks and rejects a row
that belongs to another tenant, even for an admin. Register it for your model:

```php
Gate::policy(OrderLine::class, \OpenGridAI\Laravel\Policies\GridPolicy::class);
```

Then `$this->authorize('update', $row)` in your own controllers.

## Routes

| Method | Path | Gate | Purpose |
| --- | --- | --- | --- |
| GET | `/opengrid/rows` | `opengrid.read` | Offset or keyset paging, search, allow-listed sort, MUI-style column filters |
| GET | `/opengrid/rows/export` | `opengrid.export` | Streamed, formula-safe CSV |
| GET | `/opengrid/audit` | `opengrid.audit` | Tenant audit tail plus chain verification |
| GET | `/opengrid/permissions` | auth | Effective abilities for the current principal |

`GET /opengrid/rows` accepts `page`, `pageSize`, `search`, `sort`,
`direction`, `cursor`, `filters` and `logic`. Unknown sort fields fall back to
`opengrid-ai.default_sort`; the tenant and column names never come from the
request. Passing `cursor` switches to keyset paging:

```bash
curl -H 'Authorization: Bearer …' \
  'https://app.test/opengrid/rows?search=pallet&sort=revenue&direction=desc&pageSize=25'

# Column filters use the same shape as the React filter panel.
curl -H 'Authorization: Bearer …' \
  'https://app.test/opengrid/rows?logic=and&filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%5D'
```

`filters` is URL-encoded JSON: an array of `{ field, operator, value }` or
`{ items, logicOperator }`. Fields must be in the configured `columns`
allow-list and operators must be one of `contains`, `doesNotContain`,
`equals`, `doesNotEqual`, `startsWith`, `endsWith`, `isEmpty`,
`isNotEmpty`, `greaterThan`, `greaterThanOrEqual`, `lessThan`,
`lessThanOrEqual`, `between`, `isAnyOf`. Search and filters are combined with
AND; `logic=or` combines the filter items with OR.

```json
{
  "rows": [ ... ],
  "total": 12,
  "mode": "offset",
  "page": 0,
  "pageCount": 1,
  "pageSize": 25,
  "nextCursor": null,
  "hasMore": false
}
```

## Audit log

`OpenGridAI\Laravel\Audit\DatabaseAuditLog` appends to
`opengrid_audit_entries`. Each tenant has its own SHA-256 chain: every row
stores `prev_hash` and `seq`, and `verify($tenantId)` recomputes the whole
chain. Writes run in a transaction that locks the tenant's latest row, so
concurrent requests cannot fork or duplicate a sequence number.

```php
$audit->record('grid.update', ['row' => 42, 'fields' => ['units']], $tenantId, $actorId);
$audit->recent($tenantId, 20);
$audit->verify($tenantId); // ['ok' => true, 'checked' => 21, 'brokenAt' => null]
```

A broken chain means a record was edited, reordered or removed. The chain
detects tampering; it does not prevent truncation, so ship records to an
append-only sink as well if privileged database access is in your threat model.

## Demo data

The bundled `OrderLine` model, migration and seeder are optional. Seed a demo
tenant with the repository's shared dataset:

```bash
php artisan migrate
php artisan db:seed --class="OpenGridAI\Laravel\Database\Seeders\OrderLineSeeder"
```

## AI provider

The provider-neutral proxy is `@opengrid-ai/server`. Keep `OPENGRID_AI_API_KEY`
in the server environment; the browser only ever talks to your endpoint. See
[`docs/ENTERPRISE.md`](../../../docs/ENTERPRISE.md) for the full hardening notes.

## Tests

`composer test` runs PHPUnit in a host application (Testbench). In this
monorepo the package is syntax-checked by `npm run test:php` because no Laravel
application is installed here.

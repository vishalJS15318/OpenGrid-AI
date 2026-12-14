# Laravel server-side example

The Laravel package already supports the browser filter payload in
`OpenGridAI\Laravel\Http\Controllers\GridController`. This folder also includes
a hand-written `OrdersGridController` for applications that need a custom route
or response.

## 1. Install the path packages

In the Laravel application's `composer.json`:

```json
{
  "repositories": [
    { "type": "path", "url": "../../OpenGrid-AI/packages/php/core" },
    { "type": "path", "url": "../../OpenGrid-AI/packages/php/laravel" }
  ],
  "require": {
    "opengrid-ai/core-php": "*",
    "opengrid-ai/laravel": "*"
  }
}
```

```bash
composer update opengrid-ai/core-php opengrid-ai/laravel
php artisan vendor:publish --tag=opengrid-ai-config
php artisan migrate
```

Register the service provider if package discovery is disabled:

```php
// bootstrap/providers.php
return [
    // ...
    OpenGridAI\Laravel\OpenGridServiceProvider::class,
];
```

## 2. Configure the model and allow-lists

`config/opengrid-ai.php` must point at a tenant-scoped Eloquent model and the
columns the browser is allowed to see:

```php
return [
    'model' => App\Models\OrderLine::class,
    'columns' => ['id', 'order_no', 'product', 'status', 'units', 'revenue', 'ordered_at', 'owner'],
    'search_fields' => ['order_no', 'product', 'owner'],
    'default_sort' => 'id',
    'page_size' => 50,
    'max_page_size' => 200,
    'abilities' => ['read', 'create', 'update', 'delete', 'export', 'audit'],
];
```

The model should use `OpenGridAI\Laravel\Concerns\BelongsToTenant` (or your own
global scope) so every query stays inside the current tenant.

## 3. Routes

Copy `routes/api.php` into your application, or register the packaged routes:

```php
Route::middleware(['auth:sanctum', 'opengrid.tenant'])->group(function () {
    Route::get('/opengrid/rows', [GridController::class, 'rows']);
    Route::get('/opengrid/export', [GridController::class, 'export']);
});
```

The packaged controller validates `filters` and `logic`, calls
`Grid::normalizeFilters()`, applies the filters through Eloquent and records the
result in the audit log.

## 4. Requests

```bash
curl -H "Authorization: Bearer $TOKEN" \
  "https://app.test/api/opengrid/rows?limit=25&logic=and&filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%2C%7B%22field%22%3A%22units%22%2C%22operator%22%3A%22greaterThan%22%2C%22value%22%3A10%7D%5D"
```

The custom controller accepts the same payload:

```http
GET /api/orders/grid
  ?pageSize=25
  &filters=[{"field":"status","operator":"isAnyOf","value":["Delivered","Returned"]},{"field":"revenue","operator":"between","value":[500,5000]}]
  &logic=or
  &sort=revenue
  &direction=desc
```

## Security notes

- `columns` is the allow-list. A filter for any other field is rejected.
- Operators are validated before the query is built.
- All values are bound by Eloquent / the query builder.
- `search` and filters are combined with **AND**; the filter items themselves
  use the requested `and`/`or` logic.
- Keep `pageSize` capped (`max_page_size`) and keep the route behind auth and
  tenant middleware.

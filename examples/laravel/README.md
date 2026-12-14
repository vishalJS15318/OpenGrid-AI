# Laravel adapter example

During local development, add path repositories to the Laravel application's composer.json (adjust paths to your checkout):

```json
{"repositories":[{"type":"path","url":"../OpenGrid-AI/packages/php/core","options":{"symlink":true}},{"type":"path","url":"../OpenGrid-AI/packages/php/laravel","options":{"symlink":true}}],"require":{"opengrid-ai/core-php":"^0.1","opengrid-ai/laravel":"^0.1"}}
```

Run `composer update opengrid-ai/core-php opengrid-ai/laravel`, then `php artisan vendor:publish --tag=opengrid-ai-config`.

Use the core service:

```php
use OpenGridAI\Core\Grid;
$result = app(Grid::class)->process($rows, [
  'fields' => ['sku', 'name'], 'filter' => request('q'),
  'sort' => 'sku', 'page' => 0, 'pageSize' => 25,
]);
```

The package route is GET /api/opengrid/rows and defaults to api + auth:sanctum middleware. The example controller currently uses an empty configured data array: replace it with an Eloquent query scoped to the authenticated tenant and authorized records. Add Laravel Policies/Gates for read, update and export. Never trust a client-supplied tenant ID or column list for authorization. The adapter is a wiring template, not a complete app.

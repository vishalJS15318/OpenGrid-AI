# Core PHP server-side example

`index.php` is a single-file JSON endpoint. It seeds an in-memory SQLite
database from `examples/data/orders.php`, then uses
`OpenGridAI\Core\SqlGridRepository` to run search, filters, sort and paging in
SQL.

```bash
# from the repository root
php -S 127.0.0.1:8081 -t examples/server-side/php-core
```

## Filter request

```bash
curl "http://127.0.0.1:8081/?limit=5&filters=%5B%7B%22field%22%3A%22status%22%2C%22operator%22%3A%22equals%22%2C%22value%22%3A%22Delivered%22%7D%2C%7B%22field%22%3A%22units%22%2C%22operator%22%3A%22greaterThan%22%2C%22value%22%3A20%7D%5D&logic=and&sort=revenue&direction=desc"
```

Or send the object form through a browser/JS client:

```js
const filters = {
  items: [
    { field: 'status', operator: 'isAnyOf', value: ['Delivered', 'Returned'] },
    { field: 'units', operator: 'between', value: [5, 40] },
  ],
  logicOperator: 'or',
};

const params = new URLSearchParams({
  filters: JSON.stringify(filters),
  logic: 'or',
  sort: 'revenue',
  direction: 'desc',
  limit: '25',
});
const page = await fetch('http://127.0.0.1:8081/?' + params).then((response) => response.json());
```

## What is enforced

`SqlGridRepository::page()` calls `Grid::normalizeFilters()` and then compiles
the items in `filterClause()`:

- `field` must be in `$columns` (the server-side allow-list);
- `operator` must be in the fixed operator set;
- values are named PDO parameters;
- `%` and `_` are escaped for `contains`/`startsWith`/`endsWith`;
- unknown fields or operators throw `InvalidArgumentException`, which the
  endpoint turns into a `400`.

The same `Grid::normalizeFilters()` helper is available for an in-memory
`Grid::process()` call when you do not have a database:

```php
$grid = new OpenGridAI\Core\Grid();
$result = $grid->process($rows, [
    'filters' => $_GET['filters'] ?? [],
    'logic' => $_GET['logic'] ?? 'and',
    'sort' => 'revenue',
    'direction' => 'desc',
    'page' => 0,
    'pageSize' => 25,
]);
```

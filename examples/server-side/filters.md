# Filter payload contract

The browser filter panel and every server example share one JSON shape. Send it
as the `filters` query parameter (URL-encoded JSON) and the logic as `logic`
(`and` by default) or `logicOperator`.

```http
GET /api/opengrid/rows
  ?filters=[{"field":"status","operator":"equals","value":"Delivered"},{"field":"units","operator":"greaterThan","value":10}]
  &logic=and
  &sort=revenue
  &direction=desc
  &limit=25
```

You can also send the object form:

```json
{
  "items": [
    { "field": "status", "operator": "equals", "value": "Delivered" },
    { "field": "units", "operator": "greaterThan", "value": 10 }
  ],
  "logicOperator": "and"
}
```

## Item shape

| Key | Required | Meaning |
| --- | --- | --- |
| `field` | yes | Column name from the server's allow-list |
| `operator` | yes | One of the operators below |
| `value` | usually | Single value, array for `between`, string/array for `isAnyOf` |
| `valueTo` | no | Second bound for `between` when `value` is not an array |

An item with an empty `value` is ignored by the client and by the server. That
lets a half-built UI row stay open without hiding the whole table.

## Operators

| Operator | Aliases | Example | Notes |
| --- | --- | --- | --- |
| `contains` | — | `{"field":"product","operator":"contains","value":"box"}` | Case-insensitive |
| `doesNotContain` | `notContains` | `…"value":"box"` | Includes null cells |
| `equals` | `=`, `==`, `is` | `…"value":"Delivered"` | Case-insensitive text, numeric-aware |
| `doesNotEqual` | `!=`, `<>`, `not` | `…"value":"Delivered"` | Includes null cells |
| `startsWith` | — | `…"value":"ORD-"` | Case-insensitive |
| `endsWith` | — | `…"value":".pdf"` | Case-insensitive |
| `isEmpty` | — | `{"field":"note","operator":"isEmpty"}` | `null` or `''` |
| `isNotEmpty` | — | `{"field":"note","operator":"isNotEmpty"}` | `null` or `''` excluded |
| `greaterThan` | `>`, `after` | `{"field":"units","operator":">","value":10}` | Numeric or ISO date |
| `greaterThanOrEqual` | `>=` | `…"value":10` | |
| `lessThan` | `<`, `before` | `…"value":10` | |
| `lessThanOrEqual` | `<=` | `…"value":10` | |
| `between` | — | `{"field":"units","operator":"between","value":[4,10]}` | Two values |
| `isAnyOf` | `in` | `{"field":"status","operator":"isAnyOf","value":["Delivered","Returned"]}` | Array or comma-separated string |

## Combining

- `logic=and` → every active item must match.
- `logic=or` → any active item may match.
- Free-text `search` is combined with the filter set using **AND**.

## Server-side rules

- Fields outside the allow-list return `400 Unsupported filter field: …`.
- Unknown operators return `400 Unsupported filter operator: …`.
- Invalid `filters` JSON returns `400 filters must be valid JSON`.
- At most 50 items, 50 values per `isAnyOf` and 200 characters per value.
- Values are bound SQL parameters. `%` and `_` inside `contains`/`startsWith`/
  `endsWith` are escaped in the Node and PHP SQL implementations, so a user
  typing `100%` matches the literal text instead of every row.

## Client helpers

The React filter panel sends this shape to `fetchPage({ filters, logicOperator,
search, sort, direction, cursor, pageSize })`. In your own client use the core
helpers to build and serialise it:

```js
import { serializeFilters, parseFilters, countActiveFilters } from '@opengrid-ai/core';

const payload = serializeFilters({ items, logicOperator: 'and' });
const params = new URLSearchParams({ filters: payload, logic: 'and', limit: '25' });
const page = await fetch('/api/opengrid/rows?' + params).then((response) => response.json());

const restored = parseFilters(payload);
console.log(countActiveFilters(restored));
```

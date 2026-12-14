<?php
declare(strict_types=1);

namespace OpenGridAI\Core;

require_once __DIR__ . '/FormulaEngine.php';

/**
 * Dependency-free grid helpers: filter/sort/page, formula evaluation and
 * pivot aggregation, shared by the standalone PHP example and Laravel package.
 */
final class Grid
{
    private FormulaEngine $formulas;

    public function __construct(?FormulaEngine $formulas = null)
    {
        $this->formulas = $formulas ?? new FormulaEngine();
    }

    public function process(array $rows, array $options = []): array
    {
        $fields = $options['fields'] ?? [];
        $query = mb_strtolower(trim((string) ($options['filter'] ?? '')));
        if ($query !== '') {
            $rows = array_values(array_filter($rows, static function (array $row) use ($fields, $query): bool {
                foreach ($fields as $field) {
                    if (str_contains(mb_strtolower((string) ($row[$field] ?? '')), $query)) {
                        return true;
                    }
                }
                return false;
            }));
        }

        $sort = $options['sort'] ?? null;
        if (is_string($sort) && $sort !== '') {
            $direction = ($options['direction'] ?? 'asc') === 'desc' ? -1 : 1;
            usort($rows, static function (array $a, array $b) use ($sort, $direction): int {
                $x = $a[$sort] ?? null;
                $y = $b[$sort] ?? null;
                if ($x === $y) {
                    return 0;
                }
                if ($x === null) {
                    return -$direction;
                }
                if ($y === null) {
                    return $direction;
                }
                $order = is_numeric($x) && is_numeric($y)
                    ? ($x <=> $y)
                    : strnatcasecmp((string) $x, (string) $y);
                return $order * $direction;
            });
        }

        $total = count($rows);
        $page = max(0, (int) ($options['page'] ?? 0));
        $size = max(1, min(1000, (int) ($options['pageSize'] ?? 25)));
        return [
            'rows' => array_slice($rows, $page * $size, $size),
            'total' => $total,
            'page' => $page,
            'pageSize' => $size,
            'pageCount' => (int) ceil($total / $size),
        ];
    }

    /** Evaluate one formula. Pass $rows to aggregate `[column]` across all rows. */
    public function formula(string $formula, array $row, array $rows = []): mixed
    {
        return $this->formulas->evaluate($formula, $row, $rows === [] ? null : $rows);
    }

    /**
     * Pivot with one or more row fields, column fields and value measures.
     *
     * Backwards compatible with
     * `pivot($rows, ['rowField' => 'team', 'columnField' => 'month', 'valueField' => 'amount'])`.
     * Advanced options mirror the JavaScript `pivotRows` helper:
     *   rowFields, columnFields, valueFields, aggregate, includeSubtotals.
     */
    public function pivot(array $rows, array $options = []): array
    {
        $rowFields = $options['rowFields'] ?? (isset($options['rowField']) ? [$options['rowField']] : []);
        $columnFields = $options['columnFields'] ?? (isset($options['columnField']) ? [$options['columnField']] : []);
        if ($rowFields === [] || $columnFields === []) {
            throw new \InvalidArgumentException('pivot requires at least one row field and one column field');
        }
        $aggregate = in_array($options['aggregate'] ?? 'sum', ['sum', 'avg', 'count', 'min', 'max'], true)
            ? ($options['aggregate'] ?? 'sum')
            : 'sum';
        $rawValues = $options['valueFields'] ?? (isset($options['valueField']) ? [$options['valueField']] : []);
        if ($rawValues === []) {
            throw new \InvalidArgumentException('pivot requires at least one value field');
        }

        $valueSpecs = [];
        foreach ($rawValues as $value) {
            if (is_string($value)) {
                $valueSpecs[] = ['field' => $value, 'aggregate' => $aggregate, 'label' => $value];
                continue;
            }
            $valueSpecs[] = [
                'field' => $value['field'],
                'aggregate' => in_array($value['aggregate'] ?? $aggregate, ['sum', 'avg', 'count', 'min', 'max'], true)
                    ? ($value['aggregate'] ?? $aggregate)
                    : $aggregate,
                'label' => $value['label'] ?? $value['field'],
            ];
        }

        $single = count($rawValues) === 1;
        $separator = $options['separator'] ?? ' / ';
        $valueKey = static fn (string $columnKey, array $spec): string => $single
            ? $columnKey
            : $columnKey . ' (' . $spec['label'] . ')';
        $labelsOf = static function (array $row, array $fields): array {
            $labels = [];
            foreach ($fields as $field) {
                $labels[] = (string) ($row[$field] ?? '');
            }
            return $labels;
        };

        $columnKeys = [];
        $buckets = [];
        $prefixBuckets = [];
        $grand = [];

        foreach ($rows as $row) {
            $labels = $labelsOf($row, $rowFields);
            $rowKey = json_encode($labels, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!isset($buckets[$rowKey])) {
                $buckets[$rowKey] = ['labels' => $labels, 'cells' => []];
            }
            $columnKey = implode($separator, $labelsOf($row, $columnFields));
            $columnKeys[$columnKey] = true;

            $targets = [&$buckets[$rowKey]];
            for ($depth = 1; $depth < count($rowFields); $depth++) {
                $prefixKey = $depth . '|' . json_encode(array_slice($labels, 0, $depth), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                if (!isset($prefixBuckets[$prefixKey])) {
                    $prefixBuckets[$prefixKey] = ['depth' => $depth, 'labels' => array_slice($labels, 0, $depth), 'cells' => []];
                }
                $targets[] = &$prefixBuckets[$prefixKey];
            }

            foreach ($valueSpecs as $spec) {
                $number = self::numericValue($row[$spec['field']] ?? null);
                if ($number === null) {
                    continue;
                }
                $key = $valueKey($columnKey, $spec);
                foreach ($targets as &$target) {
                    self::addMetric($target['cells'], $key, $number);
                }
                unset($target);
                self::addMetric($grand, $key, $number);
            }
            unset($target);
        }

        $sortedColumns = array_keys($columnKeys);
        usort($sortedColumns, 'strnatcasecmp');

        $valueColumns = [];
        foreach ($sortedColumns as $columnKey) {
            foreach ($valueSpecs as $spec) {
                $valueColumns[] = [
                    'key' => $valueKey($columnKey, $spec),
                    'columnKey' => $columnKey,
                    'field' => $spec['field'],
                    'aggregate' => $spec['aggregate'],
                    'label' => $spec['label'],
                ];
            }
        }

        $measureColumns = array_column($valueColumns, 'key');
        $columns = $single && count($rowFields) === 1
            ? array_merge([$rowFields[0]], $sortedColumns)
            : array_merge($rowFields, $measureColumns);

        $cellsFor = static function (array $cells) use ($valueColumns): array {
            $out = [];
            foreach ($valueColumns as $column) {
                $out[$column['key']] = self::metricValue($cells[$column['key']] ?? null, $column['aggregate']);
            }
            return $out;
        };

        $labelsFor = static function (array $a, array $b): int {
            $length = max(count($a), count($b));
            for ($index = 0; $index < $length; $index++) {
                $order = strnatcasecmp((string) ($a[$index] ?? ''), (string) ($b[$index] ?? ''));
                if ($order !== 0) {
                    return $order;
                }
            }
            return 0;
        };

        uasort($buckets, static fn (array $a, array $b): int => $labelsFor($a['labels'], $b['labels']));

        $result = [];
        $emittedPrefixes = [];
        foreach ($buckets as $bucket) {
            if (!empty($options['includeSubtotals'])) {
                for ($depth = 1; $depth < count($rowFields); $depth++) {
                    $prefixKey = $depth . '|' . json_encode(array_slice($bucket['labels'], 0, $depth), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
                    if (!isset($prefixBuckets[$prefixKey]) || isset($emittedPrefixes[$prefixKey])) {
                        continue;
                    }
                    $emittedPrefixes[$prefixKey] = true;
                    $prefix = $prefixBuckets[$prefixKey];
                    $subtotal = [];
                    foreach ($rowFields as $index => $field) {
                        if ($index < $depth) {
                            $subtotal[$field] = $prefix['labels'][$index];
                        }
                    }
                    $subtotal['__subtotal'] = true;
                    $subtotal['__depth'] = $depth;
                    $result[] = array_merge($subtotal, $cellsFor($prefix['cells']));
                }
            }
            $out = [];
            foreach ($rowFields as $index => $field) {
                $out[$field] = $bucket['labels'][$index];
            }
            if (!empty($options['includeSubtotals']) && count($rowFields) > 1) {
                $out['__subtotal'] = false;
                $out['__depth'] = count($rowFields);
            }
            $result[] = array_merge($out, $cellsFor($bucket['cells']));
        }

        $totals = [];
        foreach ($valueColumns as $column) {
            $totals[$column['key']] = self::metricValue($grand[$column['key']] ?? null, $column['aggregate']);
        }

        return [
            'columns' => $columns,
            'rows' => $result,
            'totals' => $totals,
            'valueColumns' => $valueColumns,
            'rowFields' => $rowFields,
            'columnFields' => $columnFields,
            'columnKeys' => $sortedColumns,
            'valueFields' => $valueSpecs,
            'rowField' => $rowFields[0],
            'columnField' => $columnFields[0],
        ];
    }

    public function csv(array $rows, array $columns): string
    {
        $handle = fopen('php://temp', 'r+');
        fputcsv($handle, array_map(static fn (array $column): string => $column['header'] ?? $column['field'], $columns));
        foreach ($rows as $row) {
            $line = [];
            foreach ($columns as $column) {
                $value = (string) ($row[$column['field']] ?? '');
                // Excel treats these leading characters as formulas.
                if (preg_match('/^\s*[=+\-@]/', $value) === 1) {
                    $value = "'" . $value;
                }
                $line[] = $value;
            }
            fputcsv($handle, $line);
        }
        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);
        return $csv;
    }

    private static function numericValue(mixed $value): ?float
    {
        if ($value === null || $value === '' || is_bool($value) || !is_numeric($value)) {
            return null;
        }
        $number = (float) $value;
        return is_finite($number) ? $number : null;
    }

    private static function addMetric(array &$cells, string $key, float $value): void
    {
        if (!isset($cells[$key])) {
            $cells[$key] = ['sum' => 0.0, 'count' => 0, 'min' => INF, 'max' => -INF];
        }
        $cells[$key]['sum'] += $value;
        $cells[$key]['count']++;
        $cells[$key]['min'] = min($cells[$key]['min'], $value);
        $cells[$key]['max'] = max($cells[$key]['max'], $value);
    }

    private static function metricValue(?array $metric, string $aggregate): int|float|null
    {
        if ($metric === null || $metric['count'] === 0) {
            return null;
        }
        return match ($aggregate) {
            'count' => $metric['count'],
            'min' => $metric['min'],
            'max' => $metric['max'],
            'avg' => $metric['sum'] / $metric['count'],
            default => $metric['sum'],
        };
    }
}

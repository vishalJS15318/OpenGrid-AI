import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFilters,
  compareValues,
  countActiveFilters,
  createFilterItem,
  isActiveFilter,
  matchFilter,
  normalizeFilters,
  operatorsForColumn,
  parseFilters,
  serializeFilters,
  valuesEqual,
} from '../src/filter.js';

const rows = [
  { id: 1, product: 'Corrugated Box', status: 'Delivered', units: 10, revenue: 1000, orderedAt: '2025-01-01', active: true },
  { id: 2, product: 'Packing Tape', status: 'In transit', units: 4, revenue: 400, orderedAt: '2025-01-02', active: false },
  { id: 3, product: '100% Cotton', status: 'Delivered', units: 30, revenue: 3000, orderedAt: '2025-01-03', active: true },
  { id: 4, product: '', status: null, units: 0, revenue: 0, orderedAt: '2025-01-04', active: false },
];

const ids = (result) => result.map((row) => row.id);

test('text operators match case-insensitively', () => {
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'product', operator: 'contains', value: 'BOX' }])), [1]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'product', operator: 'doesNotContain', value: 'box' }])), [2, 3, 4]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'equals', value: 'delivered' }])), [1, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'doesNotEqual', value: 'Delivered' }])), [2, 4]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'product', operator: 'startsWith', value: 'pack' }])), [2]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'product', operator: 'endsWith', value: 'TAPE' }])), [2]);
});

test('numeric and date comparisons work on mixed input', () => {
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'units', operator: 'greaterThan', value: '10' }])), [3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'units', operator: 'greaterThanOrEqual', value: 10 }])), [1, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'revenue', operator: 'between', value: [400, 3000] }])), [1, 2, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'orderedAt', operator: 'lessThan', value: '2025-01-03' }])), [1, 2]);
  assert.equal(compareValues('item10', 'item2'), 1);
  assert.equal(valuesEqual(10, '10'), true);
  assert.equal(valuesEqual('Box', 'box'), true);
});

test('empty and any-of operators handle nulls', () => {
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'isEmpty' }])), [4]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'isNotEmpty' }])), [1, 2, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'isAnyOf', value: 'Delivered, In transit' }])), [1, 2, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'isAnyOf', value: ['Delivered'] }])), [1, 3]);
  // Ordered comparisons skip null cells, like SQL `col <op> ?` (row 3 is 'Delivered' < 'M').
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'status', operator: 'lessThan', value: 'M' }])), [1, 2, 3]);
});

test('AND/OR logic and empty values', () => {
  const filters = {
    items: [
      { field: 'status', operator: 'equals', value: 'Delivered' },
      { field: 'units', operator: 'greaterThan', value: 10 },
    ],
    logicOperator: 'and',
  };
  assert.deepEqual(ids(applyFilters(rows, filters)), [3]);
  assert.deepEqual(ids(applyFilters(rows, { ...filters, logicOperator: 'or' })), [1, 3]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: 'product', operator: 'contains', value: '' }])), [1, 2, 3, 4]);
  assert.deepEqual(ids(applyFilters(rows, [])), [1, 2, 3, 4]);
  assert.deepEqual(ids(applyFilters(rows, [{ field: '', operator: 'contains', value: 'x' }])), [1, 2, 3, 4]);
});

test('normalisation accepts aliases, arrays and JSON', () => {
  const normalized = normalizeFilters({
    filters: [{ field: 'units', operator: '>', value: '5' }],
    logic: 'OR',
  });
  assert.equal(normalized.logicOperator, 'or');
  assert.equal(normalized.items[0].operator, 'greaterThan');
  assert.deepEqual(ids(applyFilters(rows, normalized)), [1, 3]);

  const parsed = parseFilters('{"items":[{"field":"status","operator":"is","value":"Delivered"}],"logicOperator":"and"}');
  assert.equal(parsed.items[0].operator, 'equals');
  assert.deepEqual(ids(applyFilters(rows, parsed)), [1, 3]);

  const parsedOr = parseFilters('{"items":[{"field":"status","operator":"equals","value":"Delivered"},{"field":"units","operator":"lessThan","value":5}],"logicOperator":"or"}');
  assert.equal(parsedOr.logicOperator, 'or');
  assert.deepEqual(ids(applyFilters(rows, parsedOr)), [1, 2, 3, 4]);

  assert.deepEqual(normalizeFilters([{ field: 'a', operator: 'between', value: '1', valueTo: '2' }]).items[0].value, ['1', '2']);
});

test('serialisation keeps only active filters', () => {
  const value = {
    items: [
      { id: 'a', field: 'status', operator: 'equals', value: 'Delivered' },
      { id: 'b', field: 'units', operator: 'contains', value: '' },
      { id: 'c', field: 'status', operator: 'isNotEmpty', value: '' },
    ],
    logicOperator: 'and',
  };
  assert.equal(countActiveFilters(value), 2);
  assert.equal(isActiveFilter(value.items[1]), false);
  const serialized = JSON.parse(serializeFilters(value));
  assert.equal(serialized.items.length, 2);
  assert.equal(serialized.items[1].operator, 'isNotEmpty');
});

test('operator catalog and item factory follow column types', () => {
  assert.ok(operatorsForColumn('number').some((operator) => operator.value === 'between'));
  assert.ok(operatorsForColumn({ type: 'boolean' }).some((operator) => operator.value === 'equals'));
  assert.ok(operatorsForColumn('select').some((operator) => operator.value === 'isAnyOf'));
  assert.ok(!operatorsForColumn('text').some((operator) => operator.value === 'between'));

  const columns = [
    { field: 'status', type: 'select' },
    { field: 'units', type: 'number', headerName: 'Units' },
  ];
  const selectItem = createFilterItem(columns);
  assert.equal(selectItem.field, 'status');
  assert.equal(selectItem.operator, 'equals');
  const numberItem = createFilterItem(columns, { field: 'units' });
  assert.equal(numberItem.field, 'units');
  assert.equal(numberItem.operator, 'equals');
  assert.notEqual(selectItem.id, numberItem.id);
});

test('single-row matching mirrors applyFilters', () => {
  assert.equal(matchFilter(rows[0], { field: 'units', operator: 'greaterThan', value: 5 }), true);
  assert.equal(matchFilter(rows[1], { field: 'units', operator: 'greaterThan', value: 5 }), false);
  assert.equal(matchFilter(rows[3], { field: 'status', operator: 'isEmpty' }), true);
  assert.equal(matchFilter(rows[3], { field: 'status', operator: 'isNotEmpty' }), false);
});

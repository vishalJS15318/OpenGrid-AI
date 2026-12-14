import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccess, validateAiFormulaResponse } from '../src/index.js';

test('normalizes and validates AI formulas against allowed columns', () => {
  assert.deepEqual(validateAiFormulaResponse({ formula: '[qty]*2' }, ['qty']), {
    formula: '=[qty]*2',
    explanation: '',
  });
  assert.equal(validateAiFormulaResponse({ formula: '=[qty]*2', explanation: 'x'.repeat(3000) }, ['qty']).explanation.length, 2000);
  assert.throws(() => validateAiFormulaResponse(null, []), /formula string/);
  assert.throws(() => validateAiFormulaResponse({ formula: 42 }, []), /formula string/);
  assert.throws(() => validateAiFormulaResponse({ formula: '[secret]+1' }, ['qty']), /unknown column/);
  assert.throws(() => validateAiFormulaResponse({ formula: '[__proto__]+1' }, ['qty']), /unknown column/);
});

test('rejects AI payloads with executable or oversized syntax', () => {
  assert.throws(() => validateAiFormulaResponse({ formula: 'window.alert(1)' }, []), /unsupported syntax/);
  assert.throws(() => validateAiFormulaResponse({ formula: '<script>alert(1)</script>' }, []), /unsupported syntax/);
  assert.throws(() => validateAiFormulaResponse({ formula: '=[a]; DROP TABLE users' }, ['a']), /unsupported syntax/);
  assert.throws(() => validateAiFormulaResponse({ formula: '=' + '1+'.repeat(300) + '1' }, []), /unsupported syntax/);
});

test('accepts the documented arithmetic subset only', () => {
  assert.equal(validateAiFormulaResponse({ formula: '([a]+[b])/2' }, ['a', 'b']).formula, '=([a]+[b])/2');
  assert.equal(validateAiFormulaResponse({ formula: '-[a]*0.5' }, ['a']).formula, '=-[a]*0.5');
});

test('evaluates roles, explicit permissions and wildcard resources', () => {
  assert.equal(canAccess({ role: 'admin' }, 'delete'), true);
  assert.equal(canAccess({ role: 'editor' }, 'delete'), false);
  assert.equal(canAccess({ role: 'viewer' }, 'read'), true);
  assert.equal(canAccess({ role: 'viewer' }, 'export'), false);
  assert.equal(canAccess({ roles: ['viewer', 'editor'] }, 'update'), true);
  assert.equal(canAccess({ role: 'unknown' }, 'read'), false);
  assert.equal(canAccess(null, 'read'), false);
  assert.equal(canAccess({ role: 'viewer', permissions: { grid: ['export'] } }, 'export'), true);
  assert.equal(canAccess({ role: 'viewer', permissions: { '*': ['audit'] } }, 'audit'), true);
  assert.equal(canAccess({ role: 'viewer', permissions: { orders: ['update'] } }, 'update'), false);
  assert.equal(canAccess({ role: 'viewer', permissions: { orders: ['update'] } }, 'update', 'orders'), true);
});

test('permissions from a hostile object do not leak across resources', () => {
  const user = JSON.parse('{"role":"viewer","permissions":{"__proto__":{"polluted":true}}}');
  assert.equal(canAccess(user, 'read'), true);
  assert.equal(canAccess(user, 'delete'), false);
  assert.equal({}.polluted, undefined);
});

import { canAccess } from '../../../packages/npm/core/src/index.js';
import { orders, principals } from '../../data/orders.js';
import { announce, el, formatValue, statusPill } from './ui.js';

const ACTIONS = ['read', 'create', 'update', 'delete', 'export', 'audit'];
const TENANT_REGIONS = {
  'tenant-north': ['North', 'Central'],
  'tenant-south': ['South'],
  'tenant-west': ['West'],
  'tenant-east': ['East'],
};
const $ = (id) => document.getElementById(id);
const log = [];

$('principal').replaceChildren(
  ...principals.map((principal) =>
    el('option', {
      value: principal.id,
      text: `${principal.name} · ${principal.role} · ${principal.tenantId}`,
    }),
  ),
);

function selected() {
  return principals.find((principal) => principal.id === $('principal').value) ?? principals[0];
}

function rowsFor(principal) {
  const regions = TENANT_REGIONS[principal.tenantId] ?? [];
  return orders.filter((row) => regions.includes(row.region));
}

function record(principal, action, allowed, rowCount) {
  log.unshift({
    at: new Date().toISOString(),
    actor: principal.name,
    role: principal.role,
    tenantId: principal.tenantId,
    action,
    decision: allowed ? 'allow' : 'deny',
    rowCount,
  });
  log.splice(30);
  $('audit').textContent = JSON.stringify(log, null, 2);
}

function render() {
  const principal = selected();
  const rows = rowsFor(principal);
  $('tenant').textContent = 'tenant: ' + principal.tenantId;
  $('visible').textContent = rows.length + ' visible rows';

  $('actions').replaceChildren(
    ...ACTIONS.map((action) => {
      const allowed = canAccess(principal, action);
      return el('button', {
        type: 'button',
        text: `${action}${allowed ? '' : ' · denied'}`,
        class: allowed ? '' : 'chip',
        'aria-label': `${action} (${allowed ? 'allowed' : 'denied'} for ${principal.role})`,
        onclick: () => {
          record(principal, action, allowed, rows.length);
          $('audit').scrollIntoView({ block: 'nearest' });
          announce(`${action} ${allowed ? 'allowed' : 'denied'} for ${principal.name}`);
        },
      });
    }),
  );

  const columns = ['orderNo', 'product', 'warehouse', 'region', 'status', 'revenue'];
  $('grid').replaceChildren(
    el(
      'table',
      {},
      el('caption', { class: 'sr-only', text: 'Tenant-scoped rows' }),
      el('thead', {}, el('tr', {}, columns.map((field) => el('th', { scope: 'col', text: field })))),
      el(
        'tbody',
        {},
        rows.slice(0, 7).map((row) =>
          el(
            'tr',
            {},
            el('td', { text: row.orderNo }),
            el('td', { text: row.product }),
            el('td', { text: row.warehouse }),
            el('td', { text: row.region }),
            el('td', {}, statusPill(row.status)),
            el('td', { class: 'num', text: formatValue(row.revenue, { type: 'currency' }) }),
          ),
        ),
      ),
    ),
  );
  $('audit').textContent = log.length ? JSON.stringify(log, null, 2) : 'No actions attempted yet.';
}

$('principal').addEventListener('change', render);
render();

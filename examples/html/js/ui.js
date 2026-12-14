/**
 * Tiny DOM helpers shared by the HTML examples.
 *
 * Everything renders through textContent / createTextNode so demo data can
 * contain quotes, angle brackets or spreadsheet formulas without becoming
 * executable markup.
 */

const numberFormat = new Intl.NumberFormat('en-IN');
const currencyFormat = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const dateFormat = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = String(value);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node && key !== 'style') node[key] = value;
    else node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  node.replaceChildren();
  return node;
}

export function formatValue(value, column = {}) {
  if (value == null || value === '') return '—';
  switch (column.type) {
    case 'currency':
      return currencyFormat.format(Number(value) || 0);
    case 'number':
      return numberFormat.format(Number(value) || 0);
    case 'date':
      return dateFormat.format(new Date(String(value) + 'T00:00:00Z'));
    default:
      return String(value);
  }
}

export function statusPill(status) {
  const tone = {
    Delivered: 'ok',
    'In transit': 'info',
    Processing: 'warn',
    Returned: 'bad',
    Cancelled: 'bad',
    active: 'ok',
    inactive: 'bad',
  }[status] || 'info';
  return el('span', { class: 'pill ' + tone, text: status ?? '—' });
}

export function download(filename, content, type = 'application/octet-stream') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function announce(message) {
  let live = document.getElementById('live-region');
  if (!live) {
    live = el('div', { id: 'live-region', class: 'sr-only', role: 'status', 'aria-live': 'polite' });
    document.body.append(live);
  }
  live.textContent = String(message);
}

export function statGrid(items) {
  return el(
    'div',
    { class: 'stats' },
    items.map(([label, value]) =>
      el('div', { class: 'stat' }, el('span', { class: 'stat-label', text: label }), el('b', { text: value })),
    ),
  );
}

export function header(title, subtitle) {
  return el(
    'header',
    {},
    el('a', { class: 'back', href: 'index.html', text: '← Examples' }),
    el('h1', { text: title }),
    subtitle ? el('p', { text: subtitle }) : null,
  );
}

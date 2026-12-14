import { virtualWindow } from '../../../packages/npm/core/src/index.js';
import { orders } from '../../data/orders.js';
import { announce, el, formatValue } from './ui.js';

const TOTAL = 100_000;
const ROW_HEIGHT = 34;
const OVERSCAN = 8;
const scroller = document.getElementById('scroller');
const space = document.getElementById('space');
const layer = document.getElementById('layer');
const info = document.getElementById('info');

space.style.height = TOTAL * ROW_HEIGHT + 'px';

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** Derive a stable, realistic row for any logical index. */
function rowAt(index) {
  const source = orders[index % orders.length];
  const units = 1 + ((index * 7) % 90);
  const unitPrice = source.unitPrice;
  return {
    id: index + 1,
    orderNo: 'ORD-' + String(20_250_000 + index),
    product: source.product,
    warehouse: source.warehouse,
    units,
    revenue: Math.round(units * unitPrice * (1 - source.discountPct / 100)),
  };
}

function render() {
  const window = virtualWindow({
    count: TOTAL,
    scrollTop: scroller.scrollTop,
    viewportHeight: scroller.clientHeight || 380,
    rowHeight: ROW_HEIGHT,
    overscan: OVERSCAN,
  });
  layer.style.transform = `translateY(${window.offsetTop}px)`;
  const fragment = document.createDocumentFragment();
  for (let index = window.start; index < window.end; index += 1) {
    const row = rowAt(index);
    const node = el(
      'div',
      {
        class: 'virtual-row',
        role: 'row',
        'aria-rowindex': index + 1,
        style: { height: ROW_HEIGHT + 'px' },
      },
      el('span', { text: row.id.toLocaleString('en-IN') }),
      el('span', { text: row.orderNo }),
      el('span', { text: row.product }),
      el('span', { text: row.warehouse }),
      el('span', { class: 'num', text: currency.format(row.revenue) }),
    );
    fragment.append(node);
  }
  layer.replaceChildren(fragment);
  info.textContent = `Rendering ${window.end - window.start} rows of ${TOTAL.toLocaleString('en-IN')} · indexes ${window.start + 1}–${window.end}`;
}

let queued = false;
scroller.addEventListener('scroll', () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
});

function jumpTo(rowNumber) {
  const target = Math.min(TOTAL, Math.max(1, Number(rowNumber) || 1));
  scroller.scrollTop = (target - 1) * ROW_HEIGHT;
  render();
  announce('Jumped to row ' + target);
}

document.getElementById('go').addEventListener('click', () => jumpTo(document.getElementById('jump').value));
document.getElementById('top').addEventListener('click', () => {
  scroller.scrollTop = 0;
  render();
  scroller.focus();
});

space.style.width = '100%';
render();

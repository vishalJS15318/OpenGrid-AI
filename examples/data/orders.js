/**
 * Deterministic demo data shared by every example (HTML, React, PHP output).
 *
 * The data is generated with a fixed seed so screenshots, tests and demos are
 * reproducible. Two rows on purpose contain spreadsheet-hostile and unicode
 * values so the CSV/export security demos have something real to protect
 * against.
 */

const CATALOG = [
  { sku: 'PKG-1001', product: 'Corrugated box · 3-ply', category: 'Packaging', unitPrice: 18.5, weightKg: 0.4 },
  { sku: 'PKG-1002', product: 'Corrugated box · 5-ply', category: 'Packaging', unitPrice: 27, weightKg: 0.7 },
  { sku: 'PKG-1003', product: 'Stretch wrap · 500mm', category: 'Packaging', unitPrice: 420, weightKg: 2.4 },
  { sku: 'PKG-1004', product: 'Kraft paper roll', category: 'Packaging', unitPrice: 165, weightKg: 1.1 },
  { sku: 'LBL-2001', product: 'Thermal label · 100×150', category: 'Labels', unitPrice: 340, weightKg: 0.9 },
  { sku: 'LBL-2002', product: 'Barcode label · 50×25', category: 'Labels', unitPrice: 210, weightKg: 0.5 },
  { sku: 'STA-3001', product: 'Packing tape · clear', category: 'Consumables', unitPrice: 48, weightKg: 0.2 },
  { sku: 'STA-3002', product: 'Packing tape · printed', category: 'Consumables', unitPrice: 62, weightKg: 0.25 },
  { sku: 'SAF-4001', product: 'Safety gloves · pair', category: 'Safety', unitPrice: 95, weightKg: 0.15 },
  { sku: 'SAF-4002', product: 'Hi-vis vest', category: 'Safety', unitPrice: 240, weightKg: 0.3 },
  { sku: 'SAF-4003', product: 'Steel-toe boot · UK 8', category: 'Safety', unitPrice: 1850, weightKg: 1.6 },
  { sku: 'TOL-5001', product: 'Hand pallet truck', category: 'Equipment', unitPrice: 14500, weightKg: 68 },
  { sku: 'TOL-5002', product: 'Barcode scanner', category: 'Equipment', unitPrice: 8900, weightKg: 0.5 },
  { sku: 'TOL-5003', product: 'Weighing scale · 300kg', category: 'Equipment', unitPrice: 6200, weightKg: 12 },
  { sku: 'OFF-6001', product: 'A4 paper · 500 sheets', category: 'Office', unitPrice: 320, weightKg: 2.5 },
  { sku: 'OFF-6002', product: 'Permanent marker · pack of 10', category: 'Office', unitPrice: 180, weightKg: 0.2 },
  { sku: 'OFF-6003', product: 'Clipboard · A4', category: 'Office', unitPrice: 130, weightKg: 0.4 },
  { sku: 'MRO-7001', product: 'Machine oil · 1L', category: 'Maintenance', unitPrice: 540, weightKg: 1 },
  { sku: 'MRO-7002', product: 'Grease cartridge', category: 'Maintenance', unitPrice: 275, weightKg: 0.45 },
  { sku: 'MRO-7003', product: 'Cleaning solvent · 5L', category: 'Maintenance', unitPrice: 760, weightKg: 5.2 },
];

const FULFILMENT = [
  { warehouse: 'Nagpur DC', region: 'Central', carrier: 'Blue Dart' },
  { warehouse: 'Pune DC', region: 'West', carrier: 'Delhivery' },
  { warehouse: 'Delhi DC', region: 'North', carrier: 'Ecom Express' },
  { warehouse: 'Chennai DC', region: 'South', carrier: 'India Post' },
  { warehouse: 'Kolkata DC', region: 'East', carrier: 'DTDC' },
];

const STATUSES = [
  { value: 'Delivered', weight: 0.6 },
  { value: 'In transit', weight: 0.18 },
  { value: 'Processing', weight: 0.1 },
  { value: 'Returned', weight: 0.07 },
  { value: 'Cancelled', weight: 0.05 },
];

const OWNERS = ['Aarav Shah', 'Mira Kapoor', 'Kabir Rao', 'Sara Iyer', 'Dev Patel', 'Isha Nair'];

const NOTES = [
  '',
  '',
  '',
  'Priority dispatch',
  'Customer requested eco packaging',
  'Partial shipment approved',
];

function mulberry32(seed) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, list) {
  return list[Math.floor(random() * list.length) % list.length];
}

function pickStatus(random) {
  let roll = random();
  for (const status of STATUSES) {
    if (roll < status.weight) return status.value;
    roll -= status.weight;
  }
  return 'Processing';
}

function isoDate(dayOffset) {
  const start = Date.UTC(2025, 0, 1);
  return new Date(start + dayOffset * 86_400_000).toISOString().slice(0, 10);
}

export function money(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
}

/** Build `count` deterministic order lines. */
export function makeOrderLines({ count = 320, seed = 20_250_101, edgeCases = true } = {}) {
  const random = mulberry32(seed);
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const item = pick(random, CATALOG);
    const site = pick(random, FULFILMENT);
    const units = 1 + Math.floor(random() * 90);
    const discountPct = Math.floor(random() * 13);
    const gross = units * item.unitPrice;
    rows.push({
      id: i + 1,
      orderNo: 'ORD-2025-' + String(Math.floor(i / 2) + 1).padStart(4, '0'),
      sku: item.sku,
      product: item.product,
      category: item.category,
      warehouse: site.warehouse,
      region: site.region,
      carrier: site.carrier,
      status: pickStatus(random),
      units,
      unitPrice: item.unitPrice,
      discountPct,
      revenue: Math.round(gross * (1 - discountPct / 100) * 100) / 100,
      weightKg: Math.round(item.weightKg * units * 10) / 10,
      orderedAt: isoDate(Math.floor(random() * 365)),
      owner: pick(random, OWNERS),
      note: pick(random, NOTES),
    });
  }

  // Deliberate edge cases for the security and formatting demos.
  if (edgeCases) {
    rows.push({
    id: count + 1,
    orderNo: 'ORD-2025-9998',
    sku: 'PKG-1003',
    product: 'Pallet wrap, 500mm "heavy duty"',
    category: 'Packaging',
    warehouse: 'Pune DC',
    region: 'West',
    carrier: 'Delhivery',
    status: 'In transit',
    units: 12,
    unitPrice: 420,
    discountPct: 5,
    revenue: Math.round(12 * 420 * 0.95 * 100) / 100,
    weightKg: 28.8,
    orderedAt: '2025-12-24',
    owner: 'Mira Kapoor',
    note: 'Contains a comma, quotes "and" unicode — 5-ply',
  });
  rows.push({
    id: count + 2,
    orderNo: 'ORD-2025-9999',
    sku: 'LBL-2001',
    product: 'Café label · limited edition',
    category: 'Labels',
    warehouse: 'Kolkata DC',
    region: 'East',
    carrier: 'DTDC',
    status: 'Processing',
    units: 3,
    unitPrice: 340,
    discountPct: 0,
    revenue: 1020,
    weightKg: 2.7,
    orderedAt: '2025-12-28',
    owner: '=HYPERLINK("https://example.invalid","open")',
    note: '=1+1 spreadsheet-injection probe',
  });
  }
  return rows;
}

export const orders = makeOrderLines();

export const orderColumns = [
  { field: 'id', headerName: 'ID', type: 'number', width: 70, align: 'right' },
  { field: 'orderNo', headerName: 'Order', width: 150 },
  { field: 'product', headerName: 'Product', width: 240 },
  { field: 'category', headerName: 'Category', width: 140 },
  { field: 'warehouse', headerName: 'Warehouse', width: 140 },
  { field: 'region', headerName: 'Region', width: 110 },
  { field: 'status', headerName: 'Status', width: 120 },
  { field: 'units', headerName: 'Units', type: 'number', width: 90, align: 'right' },
  { field: 'unitPrice', headerName: 'Unit price', type: 'currency', width: 120, align: 'right' },
  { field: 'discountPct', headerName: 'Disc %', type: 'number', width: 90, align: 'right' },
  { field: 'revenue', headerName: 'Revenue', type: 'currency', width: 140, align: 'right' },
  { field: 'weightKg', headerName: 'Weight (kg)', type: 'number', width: 120, align: 'right' },
  { field: 'orderedAt', headerName: 'Ordered', type: 'date', width: 120 },
  { field: 'owner', headerName: 'Owner', width: 150 },
];

/** Columns safe to expose to the AI formula assistant. */
export const aiFormulaColumns = [
  'units',
  'unitPrice',
  'discountPct',
  'revenue',
  'weightKg',
  'category',
  'region',
  'status',
];

/** Demo principals used by the RBAC examples. */
export const principals = [
  {
    id: 'u-101',
    name: 'Isha Nair',
    role: 'admin',
    tenantId: 'tenant-north',
    permissions: { grid: ['read', 'create', 'update', 'delete', 'export', 'audit'] },
  },
  {
    id: 'u-102',
    name: 'Kabir Rao',
    role: 'editor',
    tenantId: 'tenant-north',
    permissions: { grid: ['read', 'create', 'update', 'export'] },
  },
  {
    id: 'u-103',
    name: 'Mira Kapoor',
    role: 'viewer',
    tenantId: 'tenant-south',
    permissions: { grid: ['read'] },
  },
  {
    id: 'u-104',
    name: 'Dev Patel',
    role: 'analyst',
    tenantId: 'tenant-north',
    permissions: { grid: ['read', 'export'], '*': ['read'] },
  },
];

/** Lightweight KPI summary used in example headers. */
export function summarise(rows) {
  const revenue = rows.reduce((sum, row) => sum + (Number(row.revenue) || 0), 0);
  const units = rows.reduce((sum, row) => sum + (Number(row.units) || 0), 0);
  const orderCount = new Set(rows.map((row) => row.orderNo)).size;
  return { lines: rows.length, orderCount, units, revenue: Math.round(revenue * 100) / 100 };
}

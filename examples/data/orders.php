<?php
declare(strict_types=1);

/**
 * Deterministic demo data for the standalone PHP example.
 *
 * Mirrors the schema of examples/data/orders.js. The generator differs
 * (PHP LCG versus JS mulberry32) so the two demos are not byte-identical,
 * but both produce the same realistic warehouse schema and edge cases.
 */

function opengrid_demo_catalog(): array
{
    return [
        ['sku' => 'PKG-1001', 'product' => 'Corrugated box · 3-ply', 'category' => 'Packaging', 'unitPrice' => 18.5, 'weightKg' => 0.4],
        ['sku' => 'PKG-1002', 'product' => 'Corrugated box · 5-ply', 'category' => 'Packaging', 'unitPrice' => 27.0, 'weightKg' => 0.7],
        ['sku' => 'PKG-1003', 'product' => 'Stretch wrap · 500mm', 'category' => 'Packaging', 'unitPrice' => 420.0, 'weightKg' => 2.4],
        ['sku' => 'PKG-1004', 'product' => 'Kraft paper roll', 'category' => 'Packaging', 'unitPrice' => 165.0, 'weightKg' => 1.1],
        ['sku' => 'LBL-2001', 'product' => 'Thermal label · 100×150', 'category' => 'Labels', 'unitPrice' => 340.0, 'weightKg' => 0.9],
        ['sku' => 'LBL-2002', 'product' => 'Barcode label · 50×25', 'category' => 'Labels', 'unitPrice' => 210.0, 'weightKg' => 0.5],
        ['sku' => 'STA-3001', 'product' => 'Packing tape · clear', 'category' => 'Consumables', 'unitPrice' => 48.0, 'weightKg' => 0.2],
        ['sku' => 'STA-3002', 'product' => 'Packing tape · printed', 'category' => 'Consumables', 'unitPrice' => 62.0, 'weightKg' => 0.25],
        ['sku' => 'SAF-4001', 'product' => 'Safety gloves · pair', 'category' => 'Safety', 'unitPrice' => 95.0, 'weightKg' => 0.15],
        ['sku' => 'SAF-4002', 'product' => 'Hi-vis vest', 'category' => 'Safety', 'unitPrice' => 240.0, 'weightKg' => 0.3],
        ['sku' => 'SAF-4003', 'product' => 'Steel-toe boot · UK 8', 'category' => 'Safety', 'unitPrice' => 1850.0, 'weightKg' => 1.6],
        ['sku' => 'TOL-5001', 'product' => 'Hand pallet truck', 'category' => 'Equipment', 'unitPrice' => 14500.0, 'weightKg' => 68.0],
        ['sku' => 'TOL-5002', 'product' => 'Barcode scanner', 'category' => 'Equipment', 'unitPrice' => 8900.0, 'weightKg' => 0.5],
        ['sku' => 'TOL-5003', 'product' => 'Weighing scale · 300kg', 'category' => 'Equipment', 'unitPrice' => 6200.0, 'weightKg' => 12.0],
        ['sku' => 'OFF-6001', 'product' => 'A4 paper · 500 sheets', 'category' => 'Office', 'unitPrice' => 320.0, 'weightKg' => 2.5],
        ['sku' => 'OFF-6002', 'product' => 'Permanent marker · pack of 10', 'category' => 'Office', 'unitPrice' => 180.0, 'weightKg' => 0.2],
        ['sku' => 'OFF-6003', 'product' => 'Clipboard · A4', 'category' => 'Office', 'unitPrice' => 130.0, 'weightKg' => 0.4],
        ['sku' => 'MRO-7001', 'product' => 'Machine oil · 1L', 'category' => 'Maintenance', 'unitPrice' => 540.0, 'weightKg' => 1.0],
        ['sku' => 'MRO-7002', 'product' => 'Grease cartridge', 'category' => 'Maintenance', 'unitPrice' => 275.0, 'weightKg' => 0.45],
        ['sku' => 'MRO-7003', 'product' => 'Cleaning solvent · 5L', 'category' => 'Maintenance', 'unitPrice' => 760.0, 'weightKg' => 5.2],
    ];
}

function opengrid_demo_orders(int $count = 320): array
{
    static $cache = [];
    if (isset($cache[$count])) {
        return $cache[$count];
    }

    $catalog = opengrid_demo_catalog();
    $sites = [
        ['warehouse' => 'Nagpur DC', 'region' => 'Central', 'carrier' => 'Blue Dart'],
        ['warehouse' => 'Pune DC', 'region' => 'West', 'carrier' => 'Delhivery'],
        ['warehouse' => 'Delhi DC', 'region' => 'North', 'carrier' => 'Ecom Express'],
        ['warehouse' => 'Chennai DC', 'region' => 'South', 'carrier' => 'India Post'],
        ['warehouse' => 'Kolkata DC', 'region' => 'East', 'carrier' => 'DTDC'],
    ];
    $owners = ['Aarav Shah', 'Mira Kapoor', 'Kabir Rao', 'Sara Iyer', 'Dev Patel', 'Isha Nair'];
    $notes = ['', '', '', 'Priority dispatch', 'Customer requested eco packaging', 'Partial shipment approved'];
    $state = 20_250_101;
    $rand = static function () use (&$state): float {
        $state = ($state * 1_103_515_245 + 12_345) & 0x7FFFFFFF;
        return $state / 0x7FFFFFFF;
    };
    $rows = [];
    for ($i = 0; $i < $count; $i++) {
        $item = $catalog[(int) floor($rand() * count($catalog)) % count($catalog)];
        $site = $sites[(int) floor($rand() * count($sites)) % count($sites)];
        $units = 1 + (int) floor($rand() * 90);
        $discount = (int) floor($rand() * 13);
        $roll = $rand();
        $status = $roll < 0.60 ? 'Delivered' : ($roll < 0.78 ? 'In transit' : ($roll < 0.88 ? 'Processing' : ($roll < 0.95 ? 'Returned' : 'Cancelled')));
        $revenue = round($units * $item['unitPrice'] * (1 - $discount / 100), 2);
        $rows[] = [
            'id' => $i + 1,
            'orderNo' => 'ORD-2025-' . str_pad((string) (intdiv($i, 2) + 1), 4, '0', STR_PAD_LEFT),
            'sku' => $item['sku'],
            'product' => $item['product'],
            'category' => $item['category'],
            'warehouse' => $site['warehouse'],
            'region' => $site['region'],
            'carrier' => $site['carrier'],
            'status' => $status,
            'units' => $units,
            'unitPrice' => $item['unitPrice'],
            'discountPct' => $discount,
            'revenue' => $revenue,
            'weightKg' => round($item['weightKg'] * $units, 1),
            'orderedAt' => gmdate('Y-m-d', strtotime('2025-01-01') + (int) floor($rand() * 365) * 86_400),
            'owner' => $owners[(int) floor($rand() * count($owners)) % count($owners)],
            'note' => $notes[(int) floor($rand() * count($notes)) % count($notes)],
        ];
    }

    $rows[] = [
        'id' => $count + 1,
        'orderNo' => 'ORD-2025-9998',
        'sku' => 'PKG-1003',
        'product' => 'Pallet wrap, 500mm "heavy duty"',
        'category' => 'Packaging',
        'warehouse' => 'Pune DC',
        'region' => 'West',
        'carrier' => 'Delhivery',
        'status' => 'In transit',
        'units' => 12,
        'unitPrice' => 420.0,
        'discountPct' => 5,
        'revenue' => 4788.0,
        'weightKg' => 28.8,
        'orderedAt' => '2025-12-24',
        'owner' => 'Mira Kapoor',
        'note' => 'Contains a comma, quotes "and" unicode — 5-ply',
    ];
    $rows[] = [
        'id' => $count + 2,
        'orderNo' => 'ORD-2025-9999',
        'sku' => 'LBL-2001',
        'product' => 'Café label · limited edition',
        'category' => 'Labels',
        'warehouse' => 'Kolkata DC',
        'region' => 'East',
        'carrier' => 'DTDC',
        'status' => 'Processing',
        'units' => 3,
        'unitPrice' => 340.0,
        'discountPct' => 0,
        'revenue' => 1020.0,
        'weightKg' => 2.7,
        'orderedAt' => '2025-12-28',
        'owner' => '=HYPERLINK("https://example.invalid","open")',
        'note' => '=1+1 spreadsheet-injection probe',
    ];

    return $cache[$count] = $rows;
}

function opengrid_demo_columns(): array
{
    return [
        ['field' => 'orderNo', 'header' => 'Order', 'type' => 'text'],
        ['field' => 'product', 'header' => 'Product', 'type' => 'text'],
        ['field' => 'category', 'header' => 'Category', 'type' => 'text'],
        ['field' => 'warehouse', 'header' => 'Warehouse', 'type' => 'text'],
        ['field' => 'region', 'header' => 'Region', 'type' => 'text'],
        ['field' => 'status', 'header' => 'Status', 'type' => 'text'],
        ['field' => 'units', 'header' => 'Units', 'type' => 'number'],
        ['field' => 'unitPrice', 'header' => 'Unit price', 'type' => 'number'],
        ['field' => 'revenue', 'header' => 'Revenue', 'type' => 'number'],
        ['field' => 'orderedAt', 'header' => 'Ordered', 'type' => 'date'],
    ];
}

function opengrid_demo_summary(array $rows): array
{
    $revenue = 0.0;
    $units = 0;
    $orders = [];
    foreach ($rows as $row) {
        $revenue += (float) ($row['revenue'] ?? 0);
        $units += (int) ($row['units'] ?? 0);
        $orders[(string) ($row['orderNo'] ?? '')] = true;
    }
    return ['lines' => count($rows), 'orders' => count($orders), 'units' => $units, 'revenue' => round($revenue, 2)];
}

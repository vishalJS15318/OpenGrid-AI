<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Database\Seeders;

use Illuminate\Database\Seeder;
use OpenGridAI\Laravel\Models\OrderLine;

/**
 * Seeds every tenant in `opengrid-ai.demo_tenants` with the repository's
 * shared 322-line dataset when it is available, so the Laravel API, the PHP
 * example and the JavaScript examples show identical numbers.
 *
 * ```bash
 * php artisan db:seed --class="OpenGridAI\Laravel\Database\Seeders\OrderLineSeeder"
 * ```
 */
final class OrderLineSeeder extends Seeder
{
    public function run(): void
    {
        $dataset = dirname(__DIR__, 5) . '/examples/data/orders.php';
        if (!is_file($dataset)) {
            $this->command?->warn('Shared dataset not found; skipping OpenGrid demo rows.');

            return;
        }
        require_once $dataset;
        if (!function_exists('opengrid_demo_orders')) {
            $this->command?->warn('Shared dataset does not expose opengrid_demo_orders(); skipping.');

            return;
        }

        $rows = opengrid_demo_orders();
        $tenants = (array) config('opengrid-ai.demo_tenants', [1]);

        foreach ($tenants as $tenant) {
            foreach (array_chunk($rows, 200) as $chunk) {
                OrderLine::withoutTenantScope()->insert(array_map(
                    static fn (array $row): array => [
                        'tenant_id' => $tenant,
                        'order_no' => $row['orderNo'],
                        'sku' => $row['sku'],
                        'product' => $row['product'],
                        'category' => $row['category'],
                        'warehouse' => $row['warehouse'],
                        'region' => $row['region'],
                        'carrier' => $row['carrier'],
                        'status' => $row['status'],
                        'units' => $row['units'],
                        'unit_price' => $row['unitPrice'],
                        'discount_pct' => $row['discountPct'],
                        'revenue' => $row['revenue'],
                        'weight_kg' => $row['weightKg'],
                        'ordered_at' => $row['orderedAt'],
                        'owner' => $row['owner'],
                        'note' => $row['note'] ?? '',
                    ],
                    $chunk,
                ));
            }
        }
    }
}

<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Models;

use Illuminate\Database\Eloquent\Model;
use OpenGridAI\Laravel\Concerns\BelongsToTenant;

/**
 * Demo row model. Replace it with your own Eloquent model and add the
 * `BelongsToTenant` trait, then point `opengrid-ai.model` at it.
 *
 * @property int $id
 * @property int $tenant_id
 */
final class OrderLine extends Model
{
    use BelongsToTenant;

    public $timestamps = false;

    protected $guarded = ['id'];

    protected $casts = [
        'tenant_id' => 'integer',
        'units' => 'integer',
        'unit_price' => 'float',
        'discount_pct' => 'float',
        'revenue' => 'float',
        'weight_kg' => 'float',
        'ordered_at' => 'date:Y-m-d',
    ];

    public function getTable(): string
    {
        return (string) config('opengrid-ai.table', 'order_lines');
    }
}

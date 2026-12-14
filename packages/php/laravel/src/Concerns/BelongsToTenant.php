<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Concerns;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use RuntimeException;

/**
 * Adds tenant isolation to an Eloquent model.
 *
 * ```php
 * final class OrderLine extends Model
 * {
 *     use BelongsToTenant;
 * }
 * ```
 *
 * Every query is constrained to `config('opengrid-ai.tenant_column')`, which
 * resolves from `OpenGridAI\Laravel\Support\TenantContext` (set by the
 * `ResolveTenant` middleware). Creating a model without a tenant throws rather
 * than silently writing a row every other tenant can read.
 */
trait BelongsToTenant
{
    public static function bootBelongsToTenant(): void
    {
        static::addGlobalScope('opengrid_tenant', static function (Builder $builder): void {
            $tenant = static::resolveTenantId();
            if ($tenant === null) {
                throw new RuntimeException('A tenant must be resolved before querying tenant-scoped rows.');
            }
            $builder->where($builder->getModel()->getTable() . '.' . static::tenantColumn(), $tenant);
        });

        static::creating(static function ($model): void {
            $column = static::tenantColumn();
            if (empty($model->getAttribute($column))) {
                $model->setAttribute($column, static::resolveTenantId());
            }
            if (empty($model->getAttribute($column))) {
                throw new RuntimeException('A tenant must be resolved before creating tenant-scoped rows.');
            }
        });
    }

    public static function tenantColumn(): string
    {
        return (string) config('opengrid-ai.tenant_column', 'tenant_id');
    }

    public static function resolveTenantId(): int|string|null
    {
        if (app()->bound('opengrid.tenant')) {
            $tenant = app('opengrid.tenant');
            if (is_object($tenant) && method_exists($tenant, 'getKey')) {
                return $tenant->getKey();
            }
            if (is_scalar($tenant)) {
                return $tenant;
            }
        }

        $user = auth()->user();
        if ($user === null) {
            return null;
        }
        $attribute = (string) config('opengrid-ai.tenant_attribute', 'tenant_id');

        return $user->{$attribute} ?? null;
    }

    /** Escape the global scope deliberately, only for trusted admin tooling. */
    public static function withoutTenantScope(): Builder
    {
        return static::withoutGlobalScope('opengrid_tenant');
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo((string) config('opengrid-ai.tenant_model', 'App\\Models\\Tenant'), static::tenantColumn());
    }
}

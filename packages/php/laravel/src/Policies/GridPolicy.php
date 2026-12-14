<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Policies;

use OpenGridAI\Core\AccessPolicy;

/**
 * Laravel policy for grid rows.
 *
 * Register it for your row model:
 *
 * ```php
 * Gate::policy(OrderLine::class, \OpenGridAI\Laravel\Policies\GridPolicy::class);
 * ```
 *
 * Every check runs through `OpenGridAI\Core\AccessPolicy`, so the API and the
 * JavaScript grid share one role/permission definition. The model-based
 * methods additionally enforce that the row belongs to the caller's tenant.
 */
final class GridPolicy
{
    public function __construct(private AccessPolicy $policy)
    {
    }

    public function viewAny(mixed $user): bool
    {
        return $this->policy->allows($this->principal($user), 'read', 'grid');
    }

    public function view(mixed $user, mixed $row): bool
    {
        return $this->sameTenant($user, $row) && $this->policy->allows($this->principal($user), 'read', 'grid');
    }

    public function create(mixed $user): bool
    {
        return $this->policy->allows($this->principal($user), 'create', 'grid');
    }

    public function update(mixed $user, mixed $row): bool
    {
        return $this->sameTenant($user, $row) && $this->policy->allows($this->principal($user), 'update', 'grid');
    }

    public function delete(mixed $user, mixed $row): bool
    {
        return $this->sameTenant($user, $row) && $this->policy->allows($this->principal($user), 'delete', 'grid');
    }

    public function export(mixed $user): bool
    {
        return $this->policy->allows($this->principal($user), 'export', 'grid');
    }

    public function audit(mixed $user): bool
    {
        return $this->policy->allows($this->principal($user), 'audit', 'grid');
    }

    /** Broadcast channels and other cross-tenant surfaces. */
    public function viewTenant(mixed $user, int|string $tenantId): bool
    {
        $attribute = (string) config('opengrid-ai.tenant_attribute', 'tenant_id');

        return (string) ($user->{$attribute} ?? '') === (string) $tenantId
            && $this->policy->allows($this->principal($user), 'read', 'grid');
    }

    private function sameTenant(mixed $user, mixed $row): bool
    {
        $attribute = (string) config('opengrid-ai.tenant_column', 'tenant_id');
        $userAttribute = (string) config('opengrid-ai.tenant_attribute', 'tenant_id');
        $owner = data_get($row, $attribute);
        $mine = data_get($user, $userAttribute);

        return $owner !== null && $mine !== null && (string) $owner === (string) $mine;
    }

    private function principal(mixed $user): array
    {
        return \OpenGridAI\Laravel\Support\Principal::from($user);
    }
}

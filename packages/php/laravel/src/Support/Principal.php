<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Support;

/**
 * Normalises a host application's user model into the principal shape used by
 * `OpenGridAI\Core\AccessPolicy`.
 *
 * The default understands a `role` string, a `roles` array, a Spatie-style
 * `getRoleNames()` method, and an optional `permissions` array. Set
 * `opengrid-ai.principal_resolver` to a callable to use your own scheme.
 */
final class Principal
{
    /** @return array{id: mixed, roles: list<string>, permissions: array<string, list<string>>} */
    public static function from(mixed $user): array
    {
        if ($user === null) {
            return ['id' => null, 'roles' => [], 'permissions' => []];
        }

        $resolver = config('opengrid-ai.principal_resolver');
        if (is_callable($resolver)) {
            return array_merge(
                ['id' => null, 'roles' => [], 'permissions' => []],
                (array) $resolver($user),
            );
        }

        if (method_exists($user, 'opengridRoles')) {
            $roles = (array) $user->opengridRoles();
        } elseif (method_exists($user, 'getRoleNames')) {
            $roles = (array) $user->getRoleNames()->all();
        } elseif (isset($user->roles) && is_array($user->roles)) {
            $roles = $user->roles;
        } elseif (!empty($user->role)) {
            $roles = [$user->role];
        } else {
            $roles = [];
        }

        return [
            'id' => method_exists($user, 'getAuthIdentifier') ? $user->getAuthIdentifier() : ($user->id ?? null),
            'roles' => array_values(array_map('strval', $roles)),
            'permissions' => (array) ($user->permissions ?? []),
        ];
    }

    public static function id(mixed $user): string
    {
        $principal = self::from($user);
        $id = $principal['id'];

        return is_scalar($id) ? (string) $id : 'anonymous';
    }
}

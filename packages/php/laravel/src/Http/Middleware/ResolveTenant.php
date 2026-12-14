<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Resolves the tenant for the request and installs it in the container, so
 * `BelongsToTenant` scopes every query to it.
 *
 * Register it after your authentication middleware:
 *
 * ```php
 * Route::middleware(['api', 'auth:sanctum', 'opengrid.tenant'])->group(...);
 * ```
 */
final class ResolveTenant
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if ($user === null) {
            abort(401, 'Authentication required');
        }

        $attribute = (string) config('opengrid-ai.tenant_attribute', 'tenant_id');
        $tenant = $user->{$attribute} ?? null;
        if ($tenant === null || $tenant === '') {
            abort(403, 'Your account is not assigned to a tenant');
        }

        app()->instance('opengrid.tenant', $tenant);
        $request->attributes->set('opengrid.tenant', $tenant);

        return $next($request);
    }
}

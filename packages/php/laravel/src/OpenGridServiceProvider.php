<?php
declare(strict_types=1);

namespace OpenGridAI\Laravel;

use Illuminate\Contracts\Foundation\Application;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\ServiceProvider;
use OpenGridAI\Core\AccessPolicy;
use OpenGridAI\Core\Grid;
use OpenGridAI\Laravel\Audit\DatabaseAuditLog;
use OpenGridAI\Laravel\Http\Middleware\ResolveTenant;
use OpenGridAI\Laravel\Support\Principal;

final class OpenGridServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__ . '/../config/opengrid-ai.php', 'opengrid-ai');

        $this->app->singleton(Grid::class, static fn (): Grid => new Grid());
        $this->app->singleton(AccessPolicy::class, static fn (): AccessPolicy => new AccessPolicy());
        $this->app->singleton(DatabaseAuditLog::class, function (Application $app): DatabaseAuditLog {
            /** @var ConnectionInterface $connection */
            $connection = $app['db']->connection(config('opengrid-ai.audit.connection'));

            return new DatabaseAuditLog(
                $connection,
                (string) config('opengrid-ai.audit.table', 'opengrid_audit_entries'),
            );
        });
    }

    public function boot(): void
    {
        $this->publishes([
            __DIR__ . '/../config/opengrid-ai.php' => config_path('opengrid-ai.php'),
        ], 'opengrid-ai-config');

        $this->publishes([
            __DIR__ . '/../database/migrations' => database_path('migrations'),
        ], 'opengrid-ai-migrations');

        $this->loadMigrationsFrom(__DIR__ . '/../database/migrations');
        $this->loadRoutesFrom(__DIR__ . '/../routes/api.php');

        $this->app['router']->aliasMiddleware('opengrid.tenant', ResolveTenant::class);

        $this->registerGates();
    }

    /**
     * Gates delegate to the same `AccessPolicy` the JavaScript grid uses, so a
     * role means the same thing on both sides of the wire.
     */
    private function registerGates(): void
    {
        $policy = $this->app->make(AccessPolicy::class);
        foreach ((array) config('opengrid-ai.abilities', ['read', 'create', 'update', 'delete', 'export', 'audit']) as $ability) {
            Gate::define('opengrid.' . $ability, static function ($user) use ($policy, $ability): bool {
                return $policy->allows(Principal::from($user), (string) $ability, 'grid');
            });
        }
    }
}

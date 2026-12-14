<?php
declare(strict_types=1);

use Illuminate\Support\Facades\Route;
use OpenGridAI\Laravel\Http\Controllers\GridController;

/*
 * Every route runs behind authentication and `opengrid.tenant`, so a request
 * without a resolved tenant never reaches the controller.
 */
Route::middleware(config('opengrid-ai.middleware', ['api', 'auth:sanctum', 'opengrid.tenant']))
    ->prefix((string) config('opengrid-ai.route_prefix', 'opengrid'))
    ->group(function (): void {
        Route::get('/rows', [GridController::class, 'rows'])->name('opengrid.rows');
        Route::get('/rows/export', [GridController::class, 'export'])->name('opengrid.rows.export');
        Route::get('/audit', [GridController::class, 'audit'])->name('opengrid.audit');
        Route::get('/permissions', [GridController::class, 'permissions'])->name('opengrid.permissions');
    });

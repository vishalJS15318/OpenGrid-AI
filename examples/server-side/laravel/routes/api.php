<?php
declare(strict_types=1);

use App\Http\Controllers\OrdersGridController;
use Illuminate\Support\Facades\Route;
use OpenGridAI\Laravel\Http\Controllers\GridController;

/*
 * Packaged endpoints (tenant + policy protected). `GridController::rows()`
 * accepts `filters` and `logic` out of the box.
 */
Route::middleware(['auth:sanctum', 'opengrid.tenant'])->group(function (): void {
    Route::get('/opengrid/rows', [GridController::class, 'rows'])->name('opengrid.rows');
    Route::get('/opengrid/export', [GridController::class, 'export'])->name('opengrid.export');
    Route::get('/opengrid/audit', [GridController::class, 'audit'])->name('opengrid.audit');
    Route::get('/opengrid/permissions', [GridController::class, 'permissions'])->name('opengrid.permissions');
});

/*
 * Custom route using the hand-written example controller. Keep whichever
 * integration fits your application.
 */
Route::middleware(['auth:sanctum', 'opengrid.tenant'])
    ->get('/orders/grid', OrdersGridController::class)
    ->name('orders.grid');

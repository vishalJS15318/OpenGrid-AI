<?php
use Illuminate\Support\Facades\Route;
use OpenGridAI\Laravel\Http\Controllers\GridController;
Route::middleware(config('opengrid-ai.middleware',['api','auth:sanctum']))->prefix('opengrid')->group(function(){Route::get('/rows',[GridController::class,'rows']);});
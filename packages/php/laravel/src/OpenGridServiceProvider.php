<?php
declare(strict_types=1);
namespace OpenGridAI\Laravel;
use Illuminate\Support\ServiceProvider;
final class OpenGridServiceProvider extends ServiceProvider { public function register():void{$this->mergeConfigFrom(__DIR__.'/../config/opengrid-ai.php','opengrid-ai');$this->app->singleton(\OpenGridAI\Core\Grid::class,fn()=>new \OpenGridAI\Core\Grid());} public function boot():void{$this->publishes([__DIR__.'/../config/opengrid-ai.php'=>config_path('opengrid-ai.php')],'opengrid-ai-config');$this->loadRoutesFrom(__DIR__.'/../routes/api.php');} }
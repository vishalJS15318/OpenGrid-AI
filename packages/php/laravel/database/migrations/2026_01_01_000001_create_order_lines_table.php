<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Demo table so the bundled example model and seeder run out of the box.
 * Publish the migrations only if you want these columns; real applications
 * usually point `opengrid-ai.model` at their own table instead.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('order_lines', function (Blueprint $table): void {
            $table->id();
            $table->unsignedBigInteger('tenant_id');
            $table->string('order_no', 32);
            $table->string('sku', 32);
            $table->string('product', 120);
            $table->string('category', 40);
            $table->string('warehouse', 60);
            $table->string('region', 40);
            $table->string('carrier', 40);
            $table->string('status', 40);
            $table->integer('units');
            $table->decimal('unit_price', 12, 2);
            $table->decimal('discount_pct', 5, 2);
            $table->decimal('revenue', 14, 2);
            $table->decimal('weight_kg', 10, 2);
            $table->date('ordered_at');
            $table->string('owner', 120);
            $table->text('note')->nullable();
            $table->index(['tenant_id', 'ordered_at']);
            $table->index(['tenant_id', 'revenue']);
            $table->index(['tenant_id', 'order_no']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('order_lines');
    }
};

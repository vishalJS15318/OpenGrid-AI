<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('opengrid_audit_entries', function (Blueprint $table): void {
            $table->bigIncrements('id');
            $table->string('tenant_id')->nullable();
            $table->unsignedBigInteger('seq');
            $table->string('actor', 190)->default('anonymous');
            $table->string('action', 120);
            $table->text('context');
            $table->string('created_at', 40);
            $table->char('prev_hash', 64);
            $table->char('hash', 64);
            $table->unique(['tenant_id', 'seq']);
            $table->index(['tenant_id', 'id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('opengrid_audit_entries');
    }
};

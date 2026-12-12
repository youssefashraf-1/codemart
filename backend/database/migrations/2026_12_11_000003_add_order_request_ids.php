<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Orders get short readable numbers (ORD-7K2Q9X); the client's checkout key is kept separately
    // so a repeated submission finds the order it already created.
    public function up(): void
    {
        Schema::table('orders', function (Blueprint $t) {
            $t->uuid('request_id')->nullable()->unique()->after('id');
        });
    }

    public function down(): void
    {
        Schema::table('orders', function (Blueprint $t) {
            $t->dropUnique(['request_id']);
            $t->dropColumn('request_id');
        });
    }
};

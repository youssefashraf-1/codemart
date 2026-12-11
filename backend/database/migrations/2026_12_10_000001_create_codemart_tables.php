<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('cohorts', function (Blueprint $t) {
            $t->string('track', 16)->primary();
            $t->string('name');
            $t->unsignedTinyInteger('weeks');
            $t->decimal('tuition', 12, 2);
            $t->string('mark');
            $t->string('title');
            $t->text('detail');
        });

        Schema::create('users', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $t->string('username', 100)->unique();
            $t->string('email')->unique();
            $t->string('password');
            $t->enum('role', ['student', 'accountant', 'admin']);
            $t->rememberToken();
            $t->timestamps();
        });

        Schema::create('profiles', function (Blueprint $t) {
            $t->string('user_id', 64)->primary();
            $t->foreign('user_id')->references('id')->on('users')->cascadeOnDelete();
            $t->string('name');
            $this->track($t);
            $t->char('card_last_four', 4)->nullable();
            $t->longText('avatar')->nullable();
            $t->enum('schedule', ['Weekday mornings', 'Weekday evenings', 'Weekends'])->nullable();
            $t->boolean('updates')->default(false);
        });

        Schema::create('enrollments', function (Blueprint $t) {
            $t->id();
            $this->student($t);
            $this->track($t);
            $t->date('started_on');
            $t->unique(['student_id', 'track']);
        });

        Schema::create('tuition_plans', function (Blueprint $t) {
            $t->id();
            $t->foreignId('enrollment_id')->unique()->constrained();
            $t->decimal('tuition_at_enrollment', 12, 2);
        });

        Schema::create('installments', function (Blueprint $t) {
            $t->id();
            $t->foreignId('tuition_plan_id')->constrained();
            $t->unsignedTinyInteger('number');
            $t->unique(['tuition_plan_id', 'number']);
        });
        DB::statement('ALTER TABLE installments ADD CONSTRAINT installment_number_range CHECK (number BETWEEN 1 AND 3)');

        Schema::create('invoices', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $this->student($t);
            $this->track($t);
            $t->foreignId('installment_id')->nullable()->unique()->constrained();
            $t->string('label');
            $t->decimal('amount', 12, 2);
            $t->date('issued_on');
            $t->date('due_on');
        });

        Schema::create('payments', function (Blueprint $t) {
            $t->id();
            $t->string('invoice_id', 64)->unique();
            $t->foreign('invoice_id')->references('id')->on('invoices');
            $t->decimal('amount', 12, 2);
            $t->date('paid_on')->index();
        });

        Schema::create('instructors', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $t->string('name');
            $this->track($t);
            $t->decimal('salary', 12, 2);
            $t->decimal('royalty_percent', 5, 2);
        });

        Schema::create('digital_products', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $t->string('name');
            $t->text('description');
            $this->track($t);
            $t->enum('kind', ['Course', 'Template', 'Voucher']);
            $t->decimal('price', 12, 2);
            $this->instructor($t);
            $t->boolean('active')->default(true);
        });

        Schema::create('orders', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $this->student($t);
            $t->date('ordered_on')->index();
        });

        Schema::create('order_items', function (Blueprint $t) {
            $t->id();
            $t->string('order_id', 64);
            $t->foreign('order_id')->references('id')->on('orders');
            $t->string('product_id', 64);
            $t->foreign('product_id')->references('id')->on('digital_products');
            $t->unique(['order_id', 'product_id']);
            $t->string('product_title');
            $this->track($t);
            $t->enum('kind', ['Course', 'Template', 'Voucher']);
            $this->instructor($t);
            $t->string('instructor_name')->nullable();
            $t->decimal('sale_price', 12, 2);
            $t->decimal('royalty_percent', 5, 2);
            $t->decimal('royalty_amount', 12, 2);
        });

        Schema::create('budget_entries', function (Blueprint $t) {
            $t->string('id', 64)->primary();
            $this->track($t);
            $t->date('entry_date')->index();
            $t->enum('type', ['Income', 'Expense']);
            $t->string('label');
            $t->decimal('amount', 12, 2);
        });

        Schema::create('instructor_payroll', function (Blueprint $t) {
            $t->id();
            $t->string('instructor_id', 64);
            $t->foreign('instructor_id')->references('id')->on('instructors');
            $t->date('month_start');
            $t->decimal('salary', 12, 2);
            $t->decimal('allowances', 12, 2)->default(0);
            $t->decimal('deductions', 12, 2)->default(0);
            $t->unique(['instructor_id', 'month_start']);
        });
    }

    private function track(Blueprint $table): void
    {
        $table->string('track', 16);
        $table->foreign('track')->references('track')->on('cohorts');
    }

    private function student(Blueprint $table): void
    {
        $table->string('student_id', 64);
        $table->foreign('student_id')->references('id')->on('users');
    }

    private function instructor(Blueprint $table): void
    {
        $table->string('instructor_id', 64)->nullable();
        $table->foreign('instructor_id')->references('id')->on('instructors');
    }

    public function down(): void
    {
        foreach (['instructor_payroll', 'budget_entries', 'order_items', 'orders', 'digital_products',
            'instructors', 'payments', 'invoices', 'installments', 'tuition_plans', 'enrollments',
            'profiles', 'users', 'cohorts'] as $table) {
            Schema::dropIfExists($table);
        }
    }
};

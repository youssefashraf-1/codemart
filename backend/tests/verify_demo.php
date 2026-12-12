<?php

// Run against a freshly seeded development database. Test writes are rolled back.
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

function verify(bool $result, string $message): void
{
    if (!$result) {
        throw new RuntimeException($message);
    }
}

function expectConstraint(Closure $write, int $mysqlError): void
{
    try {
        $write();
    } catch (QueryException $error) {
        verify((int) $error->errorInfo[1] === $mysqlError, 'Unexpected database error: '.$error->getMessage());
        return;
    }
    throw new RuntimeException('Expected a MySQL constraint to reject the write.');
}

DB::beginTransaction();
try {
    foreach (['student' => 'student', 'finance' => 'accountant', 'admin' => 'admin'] as $login => $role) {
        verify(Auth::validate(['username' => $login, 'role' => $role, 'password' => 'Demo@2026']), "Login failed: $login");
    }
    verify(!Auth::validate(['username' => 'student', 'password' => 'incorrect']), 'Incorrect password accepted');

    foreach (['cohorts' => 3, 'users' => 5, 'profiles' => 5, 'instructors' => 3, 'digital_products' => 6,
        'enrollments' => 3, 'tuition_plans' => 3, 'installments' => 9, 'invoices' => 9, 'payments' => 2,
        'orders' => 3, 'order_items' => 5, 'budget_entries' => 3] as $table => $count) {
        verify(DB::table($table)->count() === $count, "Unexpected row count: $table");
    }

    $course = DB::table('digital_products as p')->join('instructors as i', 'p.instructor_id', '=', 'i.id')
        ->where('p.id', 'angular')->where('p.active', true)
        ->select('p.name', 'p.price', 'i.name as instructor', 'i.royalty_percent')->first();
    verify($course && $course->name === 'Angular in Practice' && $course->instructor === 'Dina Sami'
        && $course->price === '1250.00' && $course->royalty_percent === '12.00', 'Angular course mismatch');
    verify(!DB::table('order_items as i')->join('orders as o', 'o.id', '=', 'i.order_id')
        ->where('o.student_id', 'student-demo')->where('i.product_id', 'angular')->exists(), 'Demo student already owns Angular');
    $unpaid = DB::table('invoices as i')->leftJoin('payments as p', 'i.id', '=', 'p.invoice_id')
        ->where('i.student_id', 'student-demo')->whereNull('p.id');
    verify($unpaid->count() === 2 && (float) $unpaid->sum('i.amount') === 8000.0, 'Web tuition mismatch');

    $enrollment = DB::table('enrollments')->where('student_id', 'student-demo')->first();
    expectConstraint(fn () => DB::table('enrollments')->insert([
        'student_id' => $enrollment->student_id, 'track' => $enrollment->track, 'started_on' => $enrollment->started_on,
    ]), 1062);
    expectConstraint(fn () => DB::table('users')->where('username', 'admin')->update(['email' => 'student@codemart.example']), 1062);
    expectConstraint(fn () => DB::table('order_items')->where('order_id', 'ORD-102')->update(['product_id' => 'missing-product']), 1452);
    expectConstraint(fn () => DB::table('orders')->where('id', 'ORD-102')->update(['student_id' => 'missing-student']), 1452);

    DB::table('digital_products')->where('id', 'sql')->update(['price' => 2200, 'name' => 'New title', 'instructor_id' => 'dina']);
    DB::table('instructors')->where('id', 'karim')->update(['name' => 'Updated name', 'royalty_percent' => 20]);
    $line = DB::table('order_items')->where(['order_id' => 'ORD-102', 'product_id' => 'sql'])->first();
    verify($line->product_title === 'SQL Field Notes' && $line->instructor_id === 'karim'
        && $line->instructor_name === 'Karim Hany' && $line->sale_price === '950.00'
        && $line->royalty_percent === '10.00' && $line->royalty_amount === '95.00', 'Historical sale changed');
} finally {
    DB::rollBack();
}
echo "CodeMart MySQL fixtures, credentials, constraints and historical snapshots verified.\n";

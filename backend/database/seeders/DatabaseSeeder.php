<?php

namespace Database\Seeders;

use Carbon\CarbonImmutable;
use Illuminate\Database\Seeder;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class DatabaseSeeder extends Seeder
{
    public function run(): void
    {
        $data = json_decode(file_get_contents(__DIR__.'/data/codemart.json'), true, flags: JSON_THROW_ON_ERROR);
        $today = CarbonImmutable::today('Africa/Cairo');

        DB::transaction(function () use ($data, $today) {
            foreach ($data['cohorts'] as $row) {
                $this->insertMissing('cohorts', ['track' => $row['track']], $row);
            }

            foreach ($data['users'] as $row) {
                $id = $row['id'];
                if (!DB::table('users')->where('id', $id)->exists()) {
                    DB::table('users')->insert([
                        ...Arr::only($row, ['id', 'username', 'email', 'role']),
                        'password' => Hash::make($row['demo_login'] ? 'Demo@2026' : Str::random(64)),
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
                $this->insertMissing('profiles', ['user_id' => $id],
                    Arr::only($row, ['name', 'track', 'card_last_four', 'schedule', 'updates']));
            }

            foreach (['instructors', 'digital_products'] as $table) {
                foreach ($data[$table] as $row) {
                    $this->insertMissing($table, ['id' => $row['id']], $row);
                }
            }

            foreach ($data['enrollments'] as $row) {
                $owner = Arr::only($row, ['student_id', 'track']);
                $this->insertMissing('enrollments', $owner, ['started_on' => $today->toDateString()]);
                $enrollment = DB::table('enrollments')->where($owner)->first();
                $start = CarbonImmutable::parse($enrollment->started_on, 'Africa/Cairo');
                $planKey = ['enrollment_id' => $enrollment->id];
                $this->insertMissing('tuition_plans', $planKey, [
                    'tuition_at_enrollment' => array_sum(array_column($row['invoices'], 'amount')),
                ]);
                $planId = DB::table('tuition_plans')->where($planKey)->value('id');

                foreach ($row['invoices'] as $bill) {
                    $slot = ['tuition_plan_id' => $planId, 'number' => $bill['number']];
                    $this->insertMissing('installments', $slot, []);
                    $this->insertMissing('invoices', ['id' => $bill['id']], [
                        ...$owner,
                        'installment_id' => DB::table('installments')->where($slot)->value('id'),
                        'label' => $bill['label'],
                        'amount' => $bill['amount'],
                        'issued_on' => $start->toDateString(),
                        'due_on' => $start->addMonthsNoOverflow($bill['number'] - 1)->toDateString(),
                    ]);
                    if ($bill['paid']) {
                        $this->insertMissing('payments', ['invoice_id' => $bill['id']], [
                            'amount' => $bill['amount'], 'paid_on' => $start->toDateString(),
                        ]);
                    }
                }
            }

            foreach ($data['orders'] as $order) {
                $this->insertMissing('orders', ['id' => $order['id']], [
                    'student_id' => $order['student_id'], 'ordered_on' => $today->toDateString(),
                ]);
                foreach ($order['items'] as $item) {
                    $this->insertMissing('order_items', [
                        'order_id' => $order['id'], 'product_id' => $item['product_id'],
                    ], $item);
                }
            }

            foreach ($data['budget_entries'] as $row) {
                $this->insertMissing('budget_entries', ['id' => $row['id']], [
                    ...$row, 'entry_date' => $today->toDateString(),
                ]);
            }
        });
    }

    private function insertMissing(string $table, array $key, array $values): void
    {
        if (!DB::table($table)->where($key)->exists()) {
            DB::table($table)->insert([...$values, ...$key]);
        }
    }
}

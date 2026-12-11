<?php

// Phase 6: monthly totals against a small month calculated by hand. Run on the seeded development database;
// the fixture month (February 2025) is inserted inside a transaction and rolled back afterwards.
//
// Hand calculation for February 2025 (Cairo dates; 1 and 31 Jan / 1 Mar rows must be left out):
//   Web    fees 4,000 (CM-F1 paid 10 Feb)          sales 1,250 + 380 = 1,630 (ORD-FEB001, 3 Feb)
//          other income 0, operating 680 (lab credits)
//          payroll Dina 5,000 + 200 allowance + 150 royalty − 100 deduction = 5,250
//          income 5,630, expenses 5,930, balance −300
//   Data   fees 3,333.33 (CM-F2 paid 28 Feb)       sales 950 (ORD-FEB002, 28 Feb)
//          other income 1,750, operating 0, payroll Karim 5,200 + 95 royalty = 5,295
//          income 6,033.33, expenses 5,295, balance 738.33
//   Cyber  fees 0 (CM-F3 paid 1 Mar, CM-F4 unpaid) sales 0 (ORD-FEB003 is 1 Mar, ORD-FEB000 is 31 Jan)
//          other income 0, operating 420, payroll Mariam 5,400 base salary, no royalty
//          income 0, expenses 5,820, balance −5,820
//   Total  income 11,663.33, expenses 17,045, balance −5,381.67
use App\Support\Finance;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../vendor/autoload.php';
$app = require __DIR__.'/../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

$checks = 0;
function same(mixed $actual, mixed $expected, string $what): void
{
    global $checks;
    $checks++;
    if ($actual !== $expected) {
        throw new RuntimeException("$what: expected ".json_encode($expected).', got '.json_encode($actual));
    }
}

$month = '2025-02';
DB::beginTransaction();
try {
    same(DB::table('orders')->whereBetween('ordered_on', ['2025-01-01', '2025-03-31'])->exists(), false,
        'the fixture months start empty');

    $order = function (string $id, string $student, string $date, array $lines) {
        DB::table('orders')->insert(['id' => $id, 'student_id' => $student, 'ordered_on' => $date]);
        foreach ($lines as [$product, $title, $track, $kind, $price, $instructor, $name, $percent, $royalty]) {
            DB::table('order_items')->insert(['order_id' => $id, 'product_id' => $product, 'product_title' => $title,
                'track' => $track, 'kind' => $kind, 'sale_price' => $price, 'instructor_id' => $instructor,
                'instructor_name' => $name, 'royalty_percent' => $percent, 'royalty_amount' => $royalty]);
        }
    };
    $order('ORD-FEB000', 'cyber-demo', '2025-01-31', [['identity', 'Identity & Access', 'Cyber', 'Course', 1100, 'mariam', 'Mariam Ali', 15, 165]]);
    $order('ORD-FEB001', 'student-demo', '2025-02-03', [
        ['angular', 'Angular in Practice', 'Web', 'Course', 1250, 'dina', 'Dina Sami', 12, 150],
        ['starter', 'Interface Starter Kit', 'Web', 'Template', 380, null, null, 0, 0],
    ]);
    $order('ORD-FEB002', 'data-demo', '2025-02-28', [['sql', 'SQL Field Notes', 'Data', 'Course', 950, 'karim', 'Karim Hany', 10, 95]]);
    $order('ORD-FEB003', 'cyber-demo', '2025-03-01', [['identity', 'Identity & Access', 'Cyber', 'Course', 1100, 'mariam', 'Mariam Ali', 15, 165]]);

    $invoice = function (string $id, string $student, string $track, float $amount, string $due, ?string $paid) {
        DB::table('invoices')->insert(['id' => $id, 'student_id' => $student, 'track' => $track, 'label' => "Fixture $id",
            'amount' => $amount, 'issued_on' => '2025-02-01', 'due_on' => $due]);
        if ($paid) DB::table('payments')->insert(['invoice_id' => $id, 'amount' => $amount, 'paid_on' => $paid]);
    };
    $invoice('CM-F1', 'student-demo', 'Web', 4000, '2025-02-10', '2025-02-10');
    $invoice('CM-F2', 'data-demo', 'Data', 3333.33, '2025-02-28', '2025-02-28');
    $invoice('CM-F3', 'cyber-demo', 'Cyber', 3800, '2025-02-15', '2025-03-01');
    $invoice('CM-F4', 'cyber-demo', 'Cyber', 3800, '2025-02-20', null);

    foreach ([['BF-1', 'Web', 'Expense', 680, '2025-02-14'], ['BF-2', 'Data', 'Income', 1750, '2025-02-01'],
        ['BF-3', 'Cyber', 'Expense', 420, '2025-02-28'], ['BF-4', 'Cyber', 'Expense', 999, '2025-03-01'],
        ['BF-5', 'Web', 'Income', 500, '2025-01-31']] as [$id, $track, $type, $amount, $date]) {
        DB::table('budget_entries')->insert(['id' => $id, 'track' => $track, 'type' => $type, 'label' => "Fixture $id",
            'amount' => $amount, 'entry_date' => $date]);
    }
    DB::table('instructor_payroll')->insert(['instructor_id' => 'dina', 'month_start' => '2025-02-01',
        'salary' => 5000, 'allowances' => 200, 'deductions' => 100]);

    $report = Finance::report($month);
    $byTrack = array_column($report['departments'], null, 'track');
    same($byTrack['Web'], ['track' => 'Web', 'fees' => 4000.0, 'sales' => 1630.0, 'otherIncome' => 0.0,
        'operatingExpenses' => 680.0, 'payrollExpense' => 5250.0, 'income' => 5630.0, 'expenses' => 5930.0,
        'balance' => -300.0], 'Web department');
    same($byTrack['Data'], ['track' => 'Data', 'fees' => 3333.33, 'sales' => 950.0, 'otherIncome' => 1750.0,
        'operatingExpenses' => 0.0, 'payrollExpense' => 5295.0, 'income' => 6033.33, 'expenses' => 5295.0,
        'balance' => 738.33], 'Data department');
    same($byTrack['Cyber'], ['track' => 'Cyber', 'fees' => 0.0, 'sales' => 0.0, 'otherIncome' => 0.0,
        'operatingExpenses' => 420.0, 'payrollExpense' => 5400.0, 'income' => 0.0, 'expenses' => 5820.0,
        'balance' => -5820.0], 'Cyber department');
    same($report['totals'], ['income' => 11663.33, 'expenses' => 17045.0, 'balance' => -5381.67], 'monthly totals');

    $pay = array_column($report['payroll'], null, 'id');
    same([$pay['dina']['salary'], $pay['dina']['allowances'], $pay['dina']['deductions'], $pay['dina']['royalties'], $pay['dina']['net']],
        [5000.0, 200.0, 100.0, 150.0, 5250.0], 'Dina uses the month\'s saved terms and her royalty');
    same([$pay['karim']['salary'], $pay['karim']['royalties'], $pay['karim']['net']], [5200.0, 95.0, 5295.0],
        'Karim falls back to base salary; a 28 Feb sale counts in February');
    same([$pay['mariam']['royalties'], $pay['mariam']['net']], [0.0, 5400.0], 'Mariam\'s 31 Jan and 1 Mar sales are excluded');

    // Every figure is traceable: ledger rows name their source and add up to the department totals.
    $ledger = collect($report['ledger']);
    same($ledger->where('source', 'sale')->pluck('ref')->unique()->values()->all(), ['ORD-FEB001', 'ORD-FEB002'], 'sale sources');
    same($ledger->where('source', 'payment')->pluck('ref')->values()->all(), ['CM-F1', 'CM-F2'], 'payment sources');
    same($ledger->whereIn('source', ['income', 'expense'])->pluck('ref')->sort()->values()->all(), ['BF-1', 'BF-2', 'BF-3'], 'budget sources');
    same($ledger->where('source', 'payroll')->count(), 3, 'one payroll row per instructor');
    same($ledger->where('ref', 'ORD-FEB001')->firstWhere('label', 'Angular in Practice')['royalty'], 150.0, 'sale row carries its royalty');
    foreach ($report['departments'] as $d) {
        $rows = $ledger->where('track', $d['track']);
        $cents = fn (string $source) => (int) round($rows->where('source', $source)->sum('amount') * 100);
        same([$cents('payment'), $cents('sale'), $cents('income'), $cents('expense'), $cents('payroll')],
            [(int) round($d['fees'] * 100), (int) round($d['sales'] * 100), (int) round($d['otherIncome'] * 100),
                (int) round($d['operatingExpenses'] * 100), (int) round($d['payrollExpense'] * 100)],
            "{$d['track']} ledger matches its totals");
    }
    same(array_column($report['budgetEntries'], 'id'), ['BF-2', 'BF-1', 'BF-3'], 'budget entries in date order');

    // An empty month still lists every instructor's base pay and nothing else.
    $empty = Finance::report('2025-04');
    same(array_sum(array_column($empty['departments'], 'fees')) + array_sum(array_column($empty['departments'], 'sales')), 0.0, 'empty month');
    same($empty['totals']['expenses'], 16100.0, 'base salaries 5,500 + 5,200 + 5,400');

    same(Finance::validMonth('2025-13'), false, 'month 13 rejected');
    same(Finance::validMonth('2025-1'), false, 'one-digit month rejected');
    same(Finance::range('2024-02'), ['2024-02-01', '2024-02-29'], 'leap-year February');
} finally {
    DB::rollBack();
}
echo "Monthly finance report matches the hand-calculated February 2025 ledger ($checks checks).\n";

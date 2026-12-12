<?php

// Unit checks for the three-part tuition rule. Needs Composer's autoloader only (no database).
use App\Support\Tuition;
use Carbon\CarbonImmutable;

require __DIR__.'/../vendor/autoload.php';

$checks = 0;
function same(mixed $actual, mixed $expected, string $what): void
{
    global $checks;
    $checks++;
    if ($actual !== $expected) {
        throw new RuntimeException("$what: expected ".json_encode($expected).', got '.json_encode($actual));
    }
}

$cents = fn (array $amounts) => array_sum(array_map(fn ($a) => (int) round($a * 100), $amounts));

// Seeded cohorts divide evenly.
same(Tuition::split(12000), [4000, 4000, 4000], 'Web split');
same(Tuition::split(10500), [3500, 3500, 3500], 'Data split');
same(Tuition::split('11400.00'), [3800, 3800, 3800], 'Cyber split from a MySQL decimal string');

// Uneven totals: leftover piastres go to the first installments and the sum is exact.
same(Tuition::split(10000), [3333.34, 3333.33, 3333.33], 'one leftover piastre');
same(Tuition::split(100.02), [33.34, 33.34, 33.34], 'two leftover piastres');
same(Tuition::split(0.03), [0.01, 0.01, 0.01], 'smallest valid total');
foreach ([10000, 100.01, 100.02, 12345.67, 999999.99, 0.05, 7] as $total) {
    $parts = Tuition::split($total);
    same(count($parts), 3, "three parts for $total");
    same($cents($parts), (int) round($total * 100), "parts add up to $total");
    same(max($parts) * 100 - min($parts) * 100 <= 1.0001, true, "parts of $total differ by at most one piastre");
}
try {
    Tuition::split(0.02);
    throw new LogicException('A total below three piastres was accepted.');
} catch (InvalidArgumentException) {
    $checks++;
}

// Due dates: first on the start date, then monthly, clamped to short months (matches domain.ts addMonths).
$dues = fn (string $start) => array_column(Tuition::schedule(12000, CarbonImmutable::parse($start)), 'dueOn');
same($dues('2026-12-11'), ['2026-12-11', '2027-01-11', '2027-02-11'], 'monthly due dates');
same($dues('2027-12-31'), ['2027-12-31', '2028-01-31', '2028-02-29'], 'leap-year February clamp');
same($dues('2026-11-30'), ['2026-11-30', '2026-12-30', '2027-01-30'], 'month-end start');
same(array_column(Tuition::schedule(10000, CarbonImmutable::parse('2026-01-31')), 'number'), [1, 2, 3], 'installment numbers');

// Status is derived from the payment and the Cairo date.
$today = CarbonImmutable::parse('2026-12-11');
same(Tuition::status(null, '2026-12-11', $today), 'Due', 'due today is not overdue');
same(Tuition::status(null, '2026-12-10', $today), 'Overdue', 'past due date');
same(Tuition::status('2026-12-01', '2026-11-01', $today), 'Paid', 'paid late is still paid');

echo "Tuition rounding, schedule and status verified ($checks checks).\n";

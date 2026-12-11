<?php

namespace App\Support;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * CodeMart's monthly finance report, calculated from saved MySQL transactions.
 *
 * Reporting convention (same as domain.ts monthlyReport): every date column holds a Cairo calendar date.
 * Digital sales count in the month of their order date, tuition in the month of its payment date, and
 * budget entries in the month of their entry date. Payroll uses the month's saved terms (or the
 * instructor's base salary) plus royalties earned on course sales ordered that month.
 *
 * All sums are made in piastres (integers) so totals match a hand calculation to the last piastre.
 */
final class Finance
{
    public const TRACKS = ['Web', 'Data', 'Cyber'];

    public static function validMonth(string $month): bool
    {
        return (bool) preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month);
    }

    /** @return array{0:string,1:string} first and last Cairo date of the month */
    public static function range(string $month): array
    {
        $start = CarbonImmutable::parse($month.'-01', 'Africa/Cairo');
        return [$start->toDateString(), $start->endOfMonth()->toDateString()];
    }

    private static function cents(float|int|string|null $amount): int
    {
        return (int) round(((float) $amount) * 100);
    }

    private static function egp(int $cents): float
    {
        return $cents / 100;
    }

    /** Instructor pay for the month: saved terms or base salary, plus royalties from that month's orders. */
    public static function payroll(string $month): array
    {
        [$from, $to] = self::range($month);
        $terms = DB::table('instructor_payroll')->where('month_start', $from)->get()->keyBy('instructor_id');
        $royalties = DB::table('order_items as i')->join('orders as o', 'o.id', '=', 'i.order_id')
            ->whereBetween('o.ordered_on', [$from, $to])->whereNotNull('i.instructor_id')
            ->get(['i.instructor_id', 'i.royalty_amount'])->groupBy('instructor_id')
            ->map(fn ($rows) => $rows->sum(fn ($row) => self::cents($row->royalty_amount)));

        return DB::table('instructors')->orderByRaw("FIELD(track,'Web','Data','Cyber')")->orderBy('name')->get()
            ->map(function ($person) use ($terms, $royalties) {
                $t = $terms->get($person->id);
                $salary = self::cents($t->salary ?? $person->salary);
                $allowances = self::cents($t->allowances ?? 0);
                $deductions = self::cents($t->deductions ?? 0);
                $earned = $royalties->get($person->id, 0);
                return ['id' => $person->id, 'name' => $person->name, 'track' => $person->track,
                    'royalty' => (float) $person->royalty_percent, 'salary' => self::egp($salary),
                    'allowances' => self::egp($allowances), 'deductions' => self::egp($deductions),
                    'royalties' => self::egp($earned), 'net' => self::egp($salary + $allowances + $earned - $deductions)];
            })->values()->all();
    }

    /**
     * Every figure behind the month's department totals, one row per source record:
     * order lines (sale), tuition payments (payment), budget entries (income/expense) and instructor pay (payroll).
     */
    public static function ledger(string $month, ?array $payroll = null): array
    {
        [$from, $to] = self::range($month);
        $sales = DB::table('order_items as i')->join('orders as o', 'o.id', '=', 'i.order_id')
            ->leftJoin('profiles as s', 's.user_id', '=', 'o.student_id')
            ->whereBetween('o.ordered_on', [$from, $to])->orderBy('o.ordered_on')->orderBy('o.id')->orderBy('i.id')
            ->get(['i.id', 'o.id as order_id', 'o.ordered_on', 'i.product_id', 'i.track', 'i.product_title', 'i.kind', 'i.sale_price',
                'i.instructor_name', 'i.royalty_amount', 's.name as student'])
            ->map(fn ($r) => ['id' => 'sale-'.$r->id, 'source' => 'sale', 'ref' => $r->order_id, 'date' => $r->ordered_on,
                'track' => $r->track, 'label' => $r->product_title,
                'detail' => trim(($r->student ?? 'Deleted account').' · '.$r->kind.($r->instructor_name ? ' · '.$r->instructor_name : '')),
                'amount' => (float) $r->sale_price, 'royalty' => (float) $r->royalty_amount, 'productId' => $r->product_id]);

        $payments = DB::table('payments as p')->join('invoices as v', 'v.id', '=', 'p.invoice_id')
            ->leftJoin('profiles as s', 's.user_id', '=', 'v.student_id')
            ->whereBetween('p.paid_on', [$from, $to])->orderBy('p.paid_on')->orderBy('p.id')
            ->get(['p.id', 'p.invoice_id', 'p.paid_on', 'p.amount', 'v.track', 'v.label', 's.name as student'])
            ->map(fn ($r) => ['id' => 'payment-'.$r->id, 'source' => 'payment', 'ref' => $r->invoice_id, 'date' => $r->paid_on,
                'track' => $r->track, 'label' => $r->label, 'detail' => ($r->student ?? 'Deleted account').' · '.$r->invoice_id,
                'amount' => (float) $r->amount]);

        $budget = DB::table('budget_entries')->whereBetween('entry_date', [$from, $to])->orderBy('entry_date')->orderBy('id')->get()
            ->map(fn ($r) => ['id' => 'budget-'.$r->id, 'source' => strtolower($r->type), 'ref' => $r->id, 'date' => $r->entry_date,
                'track' => $r->track, 'label' => $r->label, 'detail' => $r->type === 'Income' ? 'Other income' : 'Operating expense',
                'amount' => (float) $r->amount]);

        // Payroll is a monthly figure; it is dated on the month's last day.
        $pay = collect($payroll ?? self::payroll($month))->map(fn ($p) => ['id' => 'payroll-'.$p['id'], 'source' => 'payroll',
            'ref' => $p['id'], 'date' => $to, 'track' => $p['track'], 'label' => $p['name'].' · net pay',
            'detail' => 'Salary '.$p['salary'].' + allowances '.$p['allowances'].' + royalties '.$p['royalties'].' − deductions '.$p['deductions'],
            'amount' => $p['net'], 'royalty' => $p['royalties']]);

        return $sales->concat($payments)->concat($budget)
            ->sortBy(fn ($e) => $e['date'].'|'.array_search($e['source'], ['sale', 'payment', 'income', 'expense', 'payroll']).'|'.$e['id'])
            ->concat($pay)->values()->all();
    }

    /** The department report Finance shows and exports. Totals are sums of the ledger rows. */
    public static function report(string $month): array
    {
        $payroll = self::payroll($month);
        $ledger = self::ledger($month, $payroll);
        $sum = fn (string $track, string $source) => collect($ledger)
            ->filter(fn ($e) => $e['track'] === $track && $e['source'] === $source)
            ->sum(fn ($e) => self::cents($e['amount']));

        $departments = array_map(function (string $track) use ($sum) {
            $fees = $sum($track, 'payment');
            $sales = $sum($track, 'sale');
            $other = $sum($track, 'income');
            $operating = $sum($track, 'expense');
            $payrollExpense = $sum($track, 'payroll');
            $income = $fees + $sales + $other;
            $expenses = $operating + $payrollExpense;
            return ['track' => $track, 'fees' => self::egp($fees), 'sales' => self::egp($sales),
                'otherIncome' => self::egp($other), 'operatingExpenses' => self::egp($operating),
                'payrollExpense' => self::egp($payrollExpense), 'income' => self::egp($income),
                'expenses' => self::egp($expenses), 'balance' => self::egp($income - $expenses)];
        }, self::TRACKS);

        $totals = ['income' => 0, 'expenses' => 0];
        foreach ($departments as $d) {
            $totals['income'] += self::cents($d['income']);
            $totals['expenses'] += self::cents($d['expenses']);
        }

        $budgetEntries = DB::table('budget_entries')->whereBetween('entry_date', self::range($month))
            ->orderBy('entry_date')->orderBy('id')->get()->map(fn ($b) => ['id' => $b->id, 'date' => $b->entry_date,
                'label' => $b->label, 'track' => $b->track, 'type' => $b->type, 'amount' => (float) $b->amount])->all();

        return ['month' => $month, 'currency' => 'EGP', 'timeZone' => 'Africa/Cairo',
            'totals' => ['income' => self::egp($totals['income']), 'expenses' => self::egp($totals['expenses']),
                'balance' => self::egp($totals['income'] - $totals['expenses'])],
            'departments' => $departments, 'payroll' => $payroll, 'budgetEntries' => $budgetEntries, 'ledger' => $ledger];
    }
}

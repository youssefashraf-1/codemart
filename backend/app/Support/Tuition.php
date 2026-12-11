<?php

namespace App\Support;

use Carbon\CarbonImmutable;

/** CodeMart's three-part tuition rule, shared by enrollment, cohort previews and tests. */
final class Tuition
{
    public const PARTS = 3;

    /**
     * Split a tuition total into three amounts that add up to it exactly.
     * Work in piastres (1/100 EGP); leftover piastres go to the earliest installments.
     *
     * @return list<float>
     */
    public static function split(float|int|string $total): array
    {
        $cents = (int) round(((float) $total) * 100);
        if ($cents < self::PARTS) throw new \InvalidArgumentException('Tuition must cover three installments.');
        $base = intdiv($cents, self::PARTS);
        $extra = $cents % self::PARTS;
        $amounts = [];
        for ($n = 1; $n <= self::PARTS; $n++) $amounts[] = ($base + ($n <= $extra ? 1 : 0)) / 100;
        return $amounts;
    }

    /**
     * Installment 1 is due on the enrollment date; each later one a calendar month after the previous,
     * clamped to the month's last day (31 Jan → 28/29 Feb → 31 Mar), matching addMonths() in domain.ts.
     *
     * @return list<array{number:int, amount:float, dueOn:string}>
     */
    public static function schedule(float|int|string $total, CarbonImmutable $start): array
    {
        $parts = [];
        foreach (self::split($total) as $i => $amount) {
            $parts[] = ['number' => $i + 1, 'amount' => $amount, 'dueOn' => $start->addMonthsNoOverflow($i)->toDateString()];
        }
        return $parts;
    }

    public static function today(): CarbonImmutable
    {
        return CarbonImmutable::today('Africa/Cairo');
    }

    /** Paid once a payment exists; otherwise overdue after the due date (Cairo time). */
    public static function status(?string $paidOn, string $dueOn, ?CarbonImmutable $today = null): string
    {
        if ($paidOn) return 'Paid';
        return $dueOn < ($today ?? self::today())->toDateString() ? 'Overdue' : 'Due';
    }
}

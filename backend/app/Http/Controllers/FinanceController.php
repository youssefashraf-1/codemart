<?php

namespace App\Http\Controllers;

use App\Support\Finance;
use Illuminate\Support\Facades\DB;

/** Accounting's monthly reports, their JSON exports and the source records behind each report entry. */
class FinanceController
{
    private function month(string $month): string
    {
        abort_unless(Finance::validMonth($month), 422, 'Use a month in the form YYYY-MM.');
        return $month;
    }

    public function report(string $month)
    {
        return response()->json(Finance::report($this->month($month)));
    }

    /** The monthly department export: the same figures the dashboard shows, as a downloadable file. */
    public function export(string $month)
    {
        $report = Finance::report($this->month($month));
        return response()->json($report)
            ->header('Content-Disposition', "attachment; filename=\"codemart-finance-$month.json\"");
    }

    /** The instructor payroll export for one month. */
    public function payrollExport(string $month)
    {
        $month = $this->month($month);
        return response()->json(['month' => $month, 'currency' => 'EGP', 'payroll' => Finance::payroll($month)])
            ->header('Content-Disposition', "attachment; filename=\"codemart-payroll-$month.json\"");
    }

    /** The tuition payment recorded against one invoice, for tracing a report entry back to its source. */
    public function payment(string $invoice)
    {
        $p = DB::table('payments as p')->join('invoices as v', 'v.id', '=', 'p.invoice_id')
            ->leftJoin('installments as n', 'n.id', '=', 'v.installment_id')
            ->leftJoin('profiles as s', 's.user_id', '=', 'v.student_id')
            ->where('p.invoice_id', $invoice)
            ->first(['p.id', 'p.amount', 'p.paid_on', 'v.id as invoice_id', 'v.student_id', 'v.track', 'v.label',
                'v.amount as invoiced', 'v.issued_on', 'v.due_on', 'n.number', 's.name']);
        abort_unless($p, 404, 'No payment is recorded for this invoice.');
        return ['paymentId' => $p->id, 'invoiceId' => $p->invoice_id, 'studentId' => $p->student_id,
            'studentName' => $p->name ?? 'Deleted account', 'track' => $p->track, 'label' => $p->label,
            'installment' => $p->number, 'amount' => (float) $p->amount, 'invoiced' => (float) $p->invoiced,
            'issuedOn' => $p->issued_on, 'dueOn' => $p->due_on, 'paidOn' => $p->paid_on];
    }
}

<?php

namespace App\Http\Controllers;

use App\Support\Tuition;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class WorkspaceController
{
    private function cohort(object $c): array
    {
        return [
            'track' => $c->track, 'name' => $c->name, 'length' => "$c->weeks weeks",
            'price' => (float) $c->tuition, 'mark' => $c->mark, 'title' => $c->title, 'detail' => $c->detail,
            'installments' => Tuition::split($c->tuition),
        ];
    }

    public function cohorts()
    {
        return DB::table('cohorts')->orderByRaw("FIELD(track,'Web','Data','Cyber')")->get()->map(fn ($c) => $this->cohort($c));
    }

    /** One cohort with the schedule a student enrolling today would receive, and their own enrollment if any. */
    public function cohortDetail(Request $r, string $track)
    {
        $c = DB::table('cohorts')->where('track', $track)->first();
        abort_unless($c, 404, 'This cohort does not exist.');
        $student = $r->user()?->role === 'student' ? $r->user()->id : null;
        $enrollment = $student ? DB::table('enrollments')->where(['student_id' => $student, 'track' => $track])->first() : null;
        return $this->cohort($c) + [
            'schedule' => Tuition::schedule($c->tuition, Tuition::today()),
            'enrolledOn' => $enrollment?->started_on,
            'invoices' => $enrollment ? $this->invoices(fn ($q) => $q->where('i.student_id', $student)->where('i.track', $track)) : [],
        ];
    }

    /** Invoices with installment number, payment date and derived status, oldest due first. */
    private function invoices(callable $scope)
    {
        $today = Tuition::today();
        return DB::table('invoices as i')->leftJoin('payments as p','p.invoice_id','=','i.id')
            ->leftJoin('installments as n','n.id','=','i.installment_id')
            ->tap($scope)->orderBy('i.due_on')->orderBy('n.number')->orderBy('i.id')
            ->select('i.*','p.paid_on','n.number as installment')->get()
            ->map(fn ($i) => ['id' => $i->id, 'studentId' => $i->student_id,
                'track' => $i->track, 'label' => $i->label, 'amount' => (float) $i->amount,
                'installment' => $i->installment, 'issuedOn' => $i->issued_on, 'dueOn' => $i->due_on,
                'paidOn' => $i->paid_on, 'status' => Tuition::status($i->paid_on, $i->due_on, $today)]);
    }

    public function products(Request $r)
    {
        return DB::table('digital_products')->when($r->user()?->role !== 'admin', fn ($q) => $q->where('active', true))
            ->get()->map(fn ($p) => [
                'id' => $p->id, 'name' => $p->name, 'track' => $p->track, 'kind' => $p->kind,
                'description' => $p->description, 'price' => (float) $p->price,
                'instructorId' => $p->instructor_id ?? '', 'active' => (bool) $p->active,
            ]);
    }

    public function records(Request $r)
    {
        $student = $r->user()->role === 'student';
        $id = $r->user()->id;
        $scope = fn ($q) => $q->where('student_id', $id);
        $orders = DB::table('orders')->when($student, $scope)->orderByDesc('ordered_on')->orderByDesc('id')->get();
        $lines = DB::table('order_items')->whereIn('order_id', $orders->pluck('id'))->get()->groupBy('order_id');
        return response()->json([
            'products' => $this->products($r),
            'enrollments' => DB::table('enrollments')->when($student, $scope)
                ->get(['student_id as studentId','track','started_on as startedOn']),
            'invoices' => $this->invoices(fn ($q) => $q->when($student, fn ($q) => $q->where('i.student_id', $id))),
            'orders' => $orders->map(fn ($o) => ['id' => $o->id, 'studentId' => $o->student_id, 'date' => $o->ordered_on,
                'lines' => $lines->get($o->id, collect())->map(fn ($l) => ['productId' => $l->product_id,
                    'name' => $l->product_title, 'track' => $l->track, 'kind' => $l->kind, 'price' => (float) $l->sale_price,
                    'instructorId' => $student ? '' : $l->instructor_id, 'royalty' => $student ? 0 : (float) $l->royalty_amount])]),
            'accounts' => $student ? [] : DB::table('users')->join('profiles', 'profiles.user_id','=','users.id')
                ->get(['users.id','username','role','name','track']),
            'instructors' => $student ? [] : DB::table('instructors')->get()->map(fn ($i) => [
                'id' => $i->id, 'name' => $i->name, 'track' => $i->track, 'salary' => (float) $i->salary, 'royalty' => (float) $i->royalty_percent]),
            'budget' => $student ? [] : DB::table('budget_entries')->get()->map(fn ($b) => [
                'id' => $b->id, 'date' => $b->entry_date, 'label' => $b->label, 'track' => $b->track, 'type' => $b->type, 'amount' => (float) $b->amount]),
            'payroll' => $student ? [] : DB::table('instructor_payroll')->get()->map(fn ($p) => [
                'month' => substr($p->month_start,0,7), 'instructorId' => $p->instructor_id, 'salary' => (float) $p->salary,
                'allowances' => (float) $p->allowances, 'deductions' => (float) $p->deductions]),
        ])->header('Cache-Control','no-store, private');
    }

    public function receipt(Request $r, string $order)
    {
        $row = DB::table('orders')->where('student_id', $r->user()->id)->where('id', $order)->firstOrFail();
        return ['id' => $row->id, 'date' => $row->ordered_on, 'items' => DB::table('order_items')
            ->where('order_id',$order)->get(['product_id','product_title','sale_price'])];
    }

    public function download(Request $r, string $order, string $product)
    {
        $item = DB::table('orders')->join('order_items as i','orders.id','=','i.order_id')
            ->where('orders.student_id',$r->user()->id)->where('orders.id',$order)->where('i.product_id',$product)->firstOrFail();
        $contents = match ($item->kind) {
            'Course' => "Starter lesson\nWrite a project brief, build a proof of concept and document your verification checklist.",
            'Template' => "Project template\nProject name:\nGoal:\nAudience:\nInputs:\nDeliverables:\nMilestones:\nVerification checklist:",
            'Voucher' => "Sample practice voucher\nCode: ".$order.'-'.strtoupper($product),
        };
        return response("CodeMart · $item->product_title\nTrack: $item->track\nOrder: $order\n\n$contents\n")
            ->header('Content-Type','text/plain; charset=utf-8')->header('Cache-Control','private, no-store');
    }
}

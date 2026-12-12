<?php

namespace App\Http\Controllers;

use App\Support\Tuition;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class OperationsController
{
    private function today(): CarbonImmutable
    {
        return Tuition::today();
    }

    public function enroll(Request $r)
    {
        $track = $r->validate(['track' => 'required|exists:cohorts,track'])['track'];
        DB::transaction(function () use ($track, $r) {
            $owner = ['student_id' => $r->user()->id, 'track' => $track];
            DB::table('users')->where('id',$owner['student_id'])->lockForUpdate()->firstOrFail();
            abort_if(DB::table('enrollments')->where($owner)->exists(),409,'Already enrolled.');
            $c = DB::table('cohorts')->where('track',$track)->firstOrFail();
            $date = $this->today();
            $id = DB::table('enrollments')->insertGetId($owner + ['started_on' => $date->toDateString()]);
            $plan = DB::table('tuition_plans')->insertGetId(['enrollment_id' => $id,'tuition_at_enrollment' => $c->tuition]);
            foreach (Tuition::schedule($c->tuition, $date) as $part) {
                $n = $part['number'];
                $slot = DB::table('installments')->insertGetId(['tuition_plan_id' => $plan,'number' => $n]);
                DB::table('invoices')->insert($owner + ['id' => 'CM-'.Str::uuid(),'installment_id' => $slot,
                    'label' => "$c->name · Installment $n of ".Tuition::PARTS,'issued_on' => $date->toDateString(),
                    'amount' => $part['amount'],'due_on' => $part['dueOn']]);
            }
        });
        return response()->noContent();
    }

    public function checkout(Request $r)
    {
        // The bag comes from the server session; the client only sends a key that identifies this checkout attempt.
        $key = strtolower($r->validate(['requestId' => 'required|uuid'])['requestId']);
        $student = $r->user()->id;
        [$id, $created] = DB::transaction(function () use ($key, $student, $r) {
            DB::table('users')->where('id', $student)->lockForUpdate()->firstOrFail();
            if ($existing = DB::table('orders')->where('request_id', $key)->first()) {
                abort_unless($existing->student_id === $student, 409, 'This checkout key belongs to another order.');
                return [$existing->id, false];
            }
            $ids = BagController::ids($r);
            abort_unless($ids, 422, 'Your bag is empty.');
            $products = DB::table('digital_products')->whereIn('id', $ids)->lockForUpdate()->get()->keyBy('id');
            $gone = collect($ids)->reject(fn ($id) => $products->get($id)?->active)
                ->map(fn ($id) => $products->get($id)?->name ?? $id);
            abort_if($gone->isNotEmpty(), 422, 'No longer available: '.$gone->join(', ').'. Remove it from your bag to continue.');
            do { $id = 'ORD-'.$this->orderCode(); } while (DB::table('orders')->where('id', $id)->exists());
            DB::table('orders')->insert(['id' => $id, 'request_id' => $key, 'student_id' => $student,
                'ordered_on' => $this->today()->toDateString()]);
            foreach ($ids as $productId) {
                $p = $products[$productId];
                $i = $p->kind === 'Course' ? DB::table('instructors')->where('id', $p->instructor_id)->firstOrFail() : null;
                // Snapshot title, price, instructor and royalty as they are now; later catalog edits do not change this order.
                DB::table('order_items')->insert(['order_id' => $id, 'product_id' => $p->id, 'product_title' => $p->name,
                    'track' => $p->track, 'kind' => $p->kind, 'instructor_id' => $i?->id, 'instructor_name' => $i?->name,
                    'sale_price' => $p->price, 'royalty_percent' => $i?->royalty_percent ?? 0,
                    'royalty_amount' => self::royalty($p->price, $i?->royalty_percent ?? 0)]);
            }
            return [$id, true];
        });
        if ($created) $r->session()->forget(BagController::KEY);
        return response()->json(app(WorkspaceController::class)->receipt($r, $id), $created ? 201 : 200);
    }

    /** Royalty in EGP, rounded to the piastre. */
    public static function royalty(float|string $price, float|string $percent): float
    {
        return round(((float) $price) * ((float) $percent) / 100, 2);
    }

    /** Six characters without look-alikes (no 0/O, 1/I/L), easy to read out between Student and Accounting. */
    private function orderCode(): string
    {
        $alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
        $code = '';
        for ($n = 0; $n < 6; $n++) $code .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        return $code;
    }

    public function pay(Request $r, string $invoice)
    {
        DB::transaction(function () use ($r,$invoice) {
            $i = DB::table('invoices')->where('id',$invoice)->when($r->user()->role === 'student',
                fn ($q) => $q->where('student_id',$r->user()->id))->lockForUpdate()->firstOrFail();
            abort_if(DB::table('payments')->where('invoice_id',$i->id)->exists(),409,'This invoice is already paid.');
            DB::table('payments')->insert(['invoice_id'=>$i->id,'amount'=>$i->amount,'paid_on'=>$this->today()->toDateString()]);
        });
        return response()->noContent();
    }

    public function invoice(Request $r)
    {
        $v = $r->validate(['studentId'=>['required',Rule::exists('users','id')->where('role','student')->whereNull('deleted_at')],
            'track'=>'required|exists:cohorts,track','label'=>'required|string|max:255','amount'=>'required|integer|between:1,1000000','dueOn'=>'required|date_format:Y-m-d']);
        DB::table('invoices')->insert(['id'=>'CM-'.Str::uuid(),'student_id'=>$v['studentId'],'track'=>$v['track'],'label'=>$v['label'],
            'amount'=>$v['amount'],'due_on'=>$v['dueOn'],'issued_on'=>$this->today()->toDateString()]);
        return response()->noContent();
    }

    public function budget(Request $r)
    {
        $v = $r->validate(['id'=>'nullable|string|max:64','track'=>'required|exists:cohorts,track','type'=>'required|in:Income,Expense',
            'label'=>'required|string|max:255','date'=>'required|date_format:Y-m-d','amount'=>'required|integer|between:1,1000000']);
        DB::table('budget_entries')->updateOrInsert(['id'=>$v['id'] ?? 'BUD-'.Str::uuid()],['track'=>$v['track'],
            'type'=>$v['type'],'label'=>$v['label'],'entry_date'=>$v['date'],'amount'=>$v['amount']]);
        return response()->noContent();
    }

    public function deleteBudget(string $id)
    {
        abort_unless(DB::table('budget_entries')->where('id',$id)->delete(),404);
        return response()->noContent();
    }

    public function payroll(Request $r)
    {
        $money = 'required|integer|between:0,1000000';
        $v = $r->validate(['instructorId'=>'required|exists:instructors,id','month'=>'required|date_format:Y-m',
            'salary'=>$money,'allowances'=>$money,'deductions'=>$money]);
        $month = CarbonImmutable::parse($v['month'].'-01');
        $royalties = DB::table('order_items')->join('orders','orders.id','=','order_items.order_id')
            ->where('instructor_id',$v['instructorId'])->whereBetween('ordered_on',[$month->toDateString(),$month->endOfMonth()->toDateString()])->sum('royalty_amount');
        abort_if($v['deductions'] > $v['salary'] + $v['allowances'] + $royalties,422,'Deductions exceed gross pay.');
        DB::table('instructor_payroll')->upsert([['instructor_id'=>$v['instructorId'],'month_start'=>$month->toDateString(),
            'salary'=>$v['salary'],'allowances'=>$v['allowances'],'deductions'=>$v['deductions']]],['instructor_id','month_start']);
        return response()->noContent();
    }

    public function product(Request $r)
    {
        $v = $r->validate(['id'=>'nullable|string|max:64','name'=>'required|string|max:255','description'=>'required|string|max:6000',
            'price'=>'required|integer|between:1,1000000','track'=>'required|exists:cohorts,track','kind'=>'required|in:Course,Template,Voucher',
            'active'=>'required|boolean','instructorId'=>['nullable','required_if:kind,Course',Rule::exists('instructors','id')->where('track',$r->input('track'))]]);
        DB::table('digital_products')->updateOrInsert(['id'=>$v['id'] ?? 'SKU-'.Str::uuid()],[
            'name'=>$v['name'],'description'=>$v['description'],'price'=>$v['price'],'active'=>$v['active'],
            'kind'=>$v['kind'],'track'=>$v['track'],'instructor_id'=>$v['kind']==='Course' ? $v['instructorId'] : null]);
        return response()->noContent();
    }
}

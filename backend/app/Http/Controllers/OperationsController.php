<?php

namespace App\Http\Controllers;

use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class OperationsController
{
    private function today(): CarbonImmutable
    {
        return CarbonImmutable::today('Africa/Cairo');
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
            $cents = (int) round($c->tuition * 100);
            for ($n = 1; $n <= 3; $n++) {
                $slot = DB::table('installments')->insertGetId(['tuition_plan_id' => $plan,'number' => $n]);
                DB::table('invoices')->insert($owner + ['id' => 'CM-'.Str::uuid(),'installment_id' => $slot,
                    'label' => "$c->name · Installment $n of 3",'issued_on' => $date->toDateString(),
                    'amount' => (intdiv($cents,3) + ($n <= $cents % 3 ? 1 : 0)) / 100,
                    'due_on' => $date->addMonthsNoOverflow($n-1)->toDateString()]);
            }
        });
        return response()->noContent();
    }

    public function checkout(Request $r)
    {
        $data = $r->validate(['products' => 'required|array|min:1|max:100','products.*' => 'required|string|distinct',
            'requestId' => 'required|uuid']);
        $id = 'ORD-'.$data['requestId'];
        DB::transaction(function () use ($id,$r,$data) {
            DB::table('users')->where('id',$r->user()->id)->lockForUpdate()->firstOrFail();
            if ($existing = DB::table('orders')->where('id',$id)->first()) {
                abort_unless($existing->student_id === $r->user()->id,409);
                return;
            }
            $products = DB::table('digital_products')->whereIn('id',$data['products'])->where('active',true)->lockForUpdate()->get();
            abort_unless($products->count() === count($data['products']),422,'A product is unavailable.');
            DB::table('orders')->insert(['id'=>$id,'student_id'=>$r->user()->id,'ordered_on'=>$this->today()->toDateString()]);
            foreach ($products as $p) {
                $i = $p->kind === 'Course' ? DB::table('instructors')->where('id',$p->instructor_id)->firstOrFail() : null;
                DB::table('order_items')->insert(['order_id'=>$id,'product_id'=>$p->id,'product_title'=>$p->name,
                    'track'=>$p->track,'kind'=>$p->kind,'instructor_id'=>$i?->id,'instructor_name'=>$i?->name,
                    'sale_price'=>$p->price,'royalty_percent'=>$i?->royalty_percent ?? 0,
                    'royalty_amount'=>round($p->price * ($i?->royalty_percent ?? 0) / 100,2)]);
            }
        });
        return ['id'=>$id];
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

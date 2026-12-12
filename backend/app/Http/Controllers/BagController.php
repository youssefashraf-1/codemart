<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The shopping bag lives in the visitor's Laravel session (server-side, keyed by the HttpOnly session cookie).
 * Logging in keeps the session data, so a guest's bag carries over to the student account.
 */
class BagController
{
    public const KEY = 'bag';
    private const LIMIT = 50;

    public static function ids(Request $r): array
    {
        return array_values(array_unique(array_filter((array) $r->session()->get(self::KEY, []), 'is_string')));
    }

    private function shopper(Request $r): void
    {
        $role = $r->user()?->role;
        abort_if($role && $role !== 'student', 403, 'Switch to a student account to shop.');
    }

    public function show(Request $r)
    {
        $this->shopper($r);
        $ids = self::ids($r);
        $rows = DB::table('digital_products as p')->leftJoin('instructors as i', 'i.id', '=', 'p.instructor_id')
            ->whereIn('p.id', $ids)->get(['p.*', 'i.name as instructor_name'])->keyBy('id');
        // Keep the order items were added in; drop IDs that no longer exist at all.
        $items = collect($ids)->filter(fn ($id) => $rows->has($id))->map(fn ($id) => $rows[$id])->values()
            ->map(fn ($p) => WorkspaceController::product($p) + ['available' => (bool) $p->active]);
        $available = $items->where('available', true);
        return response()->json([
            'items' => $items,
            'total' => round($available->sum('price'), 2),
            'count' => $available->count(),
        ])->header('Cache-Control', 'no-store, private');
    }

    public function add(Request $r, string $product)
    {
        $this->shopper($r);
        abort_unless(DB::table('digital_products')->where(['id' => $product, 'active' => true])->exists(), 404, 'This product is unavailable.');
        $ids = self::ids($r);
        abort_if(count($ids) >= self::LIMIT && !in_array($product, $ids, true), 422, 'Your bag is full.');
        if (!in_array($product, $ids, true)) $ids[] = $product;
        $r->session()->put(self::KEY, $ids);
        return $this->show($r);
    }

    public function remove(Request $r, string $product)
    {
        $this->shopper($r);
        $r->session()->put(self::KEY, array_values(array_diff(self::ids($r), [$product])));
        return $this->show($r);
    }
}

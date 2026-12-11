<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\BagController;
use App\Http\Controllers\FinanceController;
use App\Http\Controllers\WorkspaceController;
use App\Http\Controllers\OperationsController;
use App\Http\Middleware\RequireRole;
use Illuminate\Support\Facades\Route;

Route::prefix('api')->middleware('cache.headers:private;no_store')->group(function () {
    Route::get('me', [AccountController::class, 'current']);
    Route::get('cohorts', [WorkspaceController::class, 'cohorts']);
    Route::get('cohorts/{track}', [WorkspaceController::class, 'cohortDetail']);
    Route::get('products', [WorkspaceController::class, 'products']);
    Route::get('products/{product}', [WorkspaceController::class, 'productDetail']);
    // The bag is per session; block() serialises a visitor's bag writes so quick clicks cannot overwrite each other.
    Route::get('bag', [BagController::class, 'show']);
    Route::post('bag/{product}', [BagController::class, 'add'])->block(5, 5);
    Route::delete('bag/{product}', [BagController::class, 'remove'])->block(5, 5);
    Route::post('login', [AccountController::class, 'login'])->middleware('throttle:login');
    Route::post('register', [AccountController::class, 'register'])->middleware('throttle:register');
    Route::middleware('auth')->group(function () {
        Route::post('logout', [AccountController::class, 'logout']);
        Route::get('profile', [AccountController::class, 'current']);
        Route::put('profile', [AccountController::class, 'update']);
        Route::delete('profile', [AccountController::class, 'remove']);
        Route::middleware(RequireRole::class.':student')->group(function () {
            Route::get('student/workspace', [WorkspaceController::class, 'records']);
            Route::get('orders/{order}', [WorkspaceController::class, 'receipt']);
            Route::get('orders/{order}/downloads/{product}', [WorkspaceController::class, 'download']);
            Route::post('enrollments', [OperationsController::class, 'enroll']);
            Route::post('orders', [OperationsController::class, 'checkout'])->block(10, 10);
        });
        Route::post('invoices/{invoice}/payments', [OperationsController::class, 'pay'])
            ->middleware(RequireRole::class.':student,accountant,admin');
        Route::prefix('finance')->middleware(RequireRole::class.':accountant,admin')->group(function () {
            Route::get('workspace', [WorkspaceController::class, 'records']);
            Route::get('orders/{order}', [WorkspaceController::class, 'financeOrder']);
            Route::post('invoices', [OperationsController::class, 'invoice']);
            Route::put('budget', [OperationsController::class, 'budget']);
            Route::delete('budget/{id}', [OperationsController::class, 'deleteBudget']);
            Route::put('payroll', [OperationsController::class, 'payroll']);
            Route::get('reports/{month}', [FinanceController::class, 'report']);
            Route::get('reports/{month}/export', [FinanceController::class, 'export']);
            Route::get('reports/{month}/payroll', [FinanceController::class, 'payrollExport']);
            Route::get('payments/{invoice}', [FinanceController::class, 'payment']);
        });
        Route::put('admin/products', [OperationsController::class, 'product'])->middleware(RequireRole::class.':admin');
    });
});

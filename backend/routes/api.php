<?php

use Illuminate\Support\Facades\Route;

Route::get('/health', static fn () => response()->json([
    'service' => 'codemart',
    'status' => 'ok',
])->header('Cache-Control', 'no-store'));

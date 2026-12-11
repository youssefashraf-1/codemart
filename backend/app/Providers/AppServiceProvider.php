<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        config(['session.lifetime' => (int) env('SESSION_LIFETIME', 30)]);

        // Separate buckets: an unnamed throttle:N,1 keys only by IP, so login and signup used to share one counter.
        RateLimiter::for('login', fn (Request $r) => Limit::perMinute(12)
            ->by('login|'.strtolower((string) $r->input('username')).'|'.$r->ip()));
        RateLimiter::for('register', fn (Request $r) => Limit::perMinute(8)->by('register|'.$r->ip()));
    }
}

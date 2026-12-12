<?php

// Unit checks for checkout royalties. Needs Composer's autoloader only (no database).
use App\Http\Controllers\OperationsController;

require __DIR__.'/../vendor/autoload.php';

$checks = 0;
function same(mixed $actual, mixed $expected, string $what): void
{
    global $checks;
    $checks++;
    if ($actual !== $expected) {
        throw new RuntimeException("$what: expected ".json_encode($expected).', got '.json_encode($actual));
    }
}

same(OperationsController::royalty(1250, 12), 150.0, 'Angular in Practice earns Dina EGP 150');
same(OperationsController::royalty('950.00', '10.00'), 95.0, 'MySQL decimal strings');
same(OperationsController::royalty(1100, 15), 165.0, 'Cyber course at 15%');
same(OperationsController::royalty(999, 12.5), 124.88, 'rounded half up to the piastre');
same(OperationsController::royalty(333.33, 10), 33.33, 'rounded down to the piastre');
same(OperationsController::royalty(380, 0), 0.0, 'templates and vouchers earn no royalty');

echo "Checkout royalty rounding verified ($checks checks).\n";

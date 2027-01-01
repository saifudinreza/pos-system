<?php

namespace Tests\Feature;

use App\Models\AiChatUsage;
use App\Models\AiInsight;
use App\Models\AiJob;
use App\Models\AiQueryLog;
use App\Models\Customer;
use App\Models\DebtPayment;
use App\Models\Order;
use App\Models\Product;
use App\Models\Shift;
use App\Models\Subscription;
use App\Models\Tenant;
use App\Models\Transaction;
use App\Models\User;
use App\Services\GroqService;
use App\Services\InventoryService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\View;
use Laravel\Sanctum\Sanctum;
use Maatwebsite\Excel\Facades\Excel;
use Tests\Support\StubsMidtrans;
use Tests\TestCase;

/**
 * Issue #102: toko A tidak boleh membaca, mengubah, atau ikut menghitung data
 * toko B. Route baru WAJIB didaftarkan di ROUTES dan salah satu daftar uji.
 */
class IsolationMatrixTest extends TestCase
{
    use RefreshDatabase, StubsMidtrans;

    private const ALL     = ['user', 'kasir', 'admin', 'developer'];
    private const STAFF   = ['kasir', 'admin', 'developer'];
    private const MANAGER = ['admin', 'developer'];
    private const DEV     = ['developer'];
    private const PUBLIK  = null;

    /** Semua route API dan peran yang boleh memakainya. */
    private const ROUTES = [
        'POST register' => self::PUBLIK,
        'POST login' => self::PUBLIK,
        'POST forgot-password' => self::PUBLIK,
        'POST reset-password' => self::PUBLIK,
        'GET check-tenant' => self::PUBLIK,
        'GET media/{path}' => self::PUBLIK,
        'POST webhook/midtrans' => self::PUBLIK,
        'POST webhook/midtrans-subscription' => self::PUBLIK,
        'POST logout' => self::ALL,
        'GET me' => self::ALL,
        'PUT profile' => self::ALL,
        'GET subscription' => self::ALL,
        'POST subscription/initiate' => ['admin'],
        'POST subscription/cancel-pending' => self::ALL,
        'POST tenant/qris' => self::MANAGER,
        'DELETE tenant/qris' => self::MANAGER,
        'GET products' => self::ALL,
        'GET products/{id}' => self::ALL,
        'GET categories' => self::ALL,
        'GET categories/{id}' => self::ALL,
        'POST orders' => self::ALL,
        'GET orders/{id}' => self::ALL,
        'GET orders/my/history' => self::ALL,
        'POST transactions' => self::ALL,
        'GET transactions/{id}' => self::ALL,
        'GET transactions/my/history' => self::ALL,
        'GET orders' => self::STAFF,
        'PATCH orders/{id}/status' => self::STAFF,
        'POST orders/{id}/void' => self::STAFF,
        'POST orders/{id}/receipt' => self::STAFF,
        'GET transactions' => self::STAFF,
        'PATCH transactions/{id}/cancel' => self::STAFF,
        'POST transactions/cash' => self::STAFF,
        'GET sync/catalog' => self::STAFF,
        'POST sync/orders' => self::STAFF,
        'GET debts' => self::STAFF,
        'GET customers/{id}/debts' => self::STAFF,
        'POST debts/{order}/payments' => self::STAFF,
        'GET shifts' => self::STAFF,
        'GET shifts/current' => self::STAFF,
        'POST shifts/open' => self::STAFF,
        'POST shifts/{id}/close' => self::STAFF,
        'GET shifts/{id}/report' => self::STAFF,
        'GET products/import/template' => self::STAFF,
        'POST products/import' => self::STAFF,
        'POST products' => self::STAFF,
        'PUT products/{id}' => self::STAFF,
        'DELETE products/{id}' => self::STAFF,
        'POST products/{id}/restock' => self::STAFF,
        'POST products/{id}/opname' => self::STAFF,
        'GET products/{id}/movements' => self::STAFF,
        'POST categories' => self::STAFF,
        'PUT categories/{id}' => self::STAFF,
        'DELETE categories/{id}' => self::STAFF,
        'GET reports/sales' => self::MANAGER,
        'GET reports/stock' => self::MANAGER,
        'GET reports/forecast' => self::MANAGER,
        'GET reports/sales/download' => self::MANAGER,
        'GET reports/stock/download' => self::MANAGER,
        'GET insights' => self::MANAGER,
        'POST insights/generate' => self::MANAGER,
        'GET customers' => self::MANAGER,
        'GET customers/{id}' => self::MANAGER,
        'GET users' => self::MANAGER,
        'POST users' => self::MANAGER,
        'GET users/{id}' => self::MANAGER,
        'PUT users/{id}' => self::MANAGER,
        'DELETE users/{id}' => self::MANAGER,
        'PATCH users/{id}/toggle' => self::MANAGER,
        'PATCH users/{id}/role' => self::MANAGER,
        'GET ai/logs' => self::DEV,
        'GET ai/stats' => self::DEV,
        'GET dev/tenants' => self::DEV,
        'GET dev/tenants/{id}' => self::DEV,
        'PUT dev/tenants/{id}' => self::DEV,
        'DELETE dev/tenants/{id}' => self::DEV,
        'GET dev/subscriptions' => self::DEV,
        'PATCH dev/subscriptions/{userId}/plan' => self::DEV,
        'PATCH dev/subscriptions/{userId}/toggle' => self::DEV,
        'GET ai/usage-today' => self::STAFF,
        'GET ai/jobs/{id}' => self::STAFF,
        'POST ai/query' => self::STAFF,
        'POST ai/predict-stock' => self::STAFF,
        'POST ai/recommend' => self::STAFF,
    ];

    /** Admin A memakai id milik toko B: [status, body]. {x} diisi id toko B. */
    private const DENIED = [
        'GET products/{id}' => [404, 'products/{product}'],
        'PUT products/{id}' => [404, 'products/{product}', ['name' => 'Ubah']],
        'DELETE products/{id}' => [404, 'products/{product}'],
        'POST products/{id}/restock' => [404, 'products/{product}/restock', ['quantity' => 1]],
        'POST products/{id}/opname' => [404, 'products/{product}/opname', ['actual_stock' => 1, 'note' => 'x']],
        'GET products/{id}/movements' => [404, 'products/{product}/movements'],
        'GET categories/{id}' => [404, 'categories/{category}'],
        'PUT categories/{id}' => [404, 'categories/{category}', ['name' => 'Ubah']],
        'DELETE categories/{id}' => [404, 'categories/{category}'],
        'GET orders/{id}' => [404, 'orders/{pending}'],
        'PATCH orders/{id}/status' => [404, 'orders/{pending}/status', ['status' => 'paid']],
        'POST orders/{id}/void' => [404, 'orders/{paid}/void', ['pin' => '123456', 'reason' => 'x']],
        'POST orders/{id}/receipt' => [404, 'orders/{paid}/receipt'],
        'GET transactions/{id}' => [404, 'transactions/{transaction}'],
        'PATCH transactions/{id}/cancel' => [404, 'transactions/{transaction}/cancel'],
        'POST transactions' => [404, 'transactions', ['order_id' => '{pending}']],
        'POST transactions/cash' => [404, 'transactions/cash', ['order_id' => '{pending}']],
        'POST orders' => [422, 'orders', ['items' => [['product_id' => '{product}', 'quantity' => 1]]]],
        'POST shifts/{id}/close' => [404, 'shifts/{shift}/close', ['closing_balance' => 0]],
        'GET shifts/{id}/report' => [404, 'shifts/{shift}/report'],
        'GET customers/{id}' => [404, 'customers/{customer}'],
        'GET customers/{id}/debts' => [404, 'customers/{customer}/debts'],
        'POST debts/{order}/payments' => [404, 'debts/{kasbon}/payments', [
            'amount' => 1000, 'method' => 'transfer', 'client_key' => '11111111-1111-4111-8111-111111111111',
        ]],
        'GET users/{id}' => [404, 'users/{kasir}'],
        'PUT users/{id}' => [404, 'users/{kasir}', ['name' => 'Ubah']],
        'DELETE users/{id}' => [404, 'users/{kasir}'],
        'PATCH users/{id}/toggle' => [404, 'users/{kasir}/toggle'],
        'PATCH users/{id}/role' => [404, 'users/{kasir}/role', ['role' => 'user']],
        'GET ai/jobs/{id}' => [403, 'ai/jobs/{job}'],
        'POST products' => [422, 'products', [
            'category_id' => '{category}', 'name' => 'X', 'sku' => 'X-1', 'price' => 1, 'stock' => 1,
        ]],
    ];

    /** Daftar & agregat: jawaban toko A harus sama persis sebelum dan sesudah toko B ada. */
    private const UNCHANGED = [
        'GET me' => ['me'],
        'GET subscription' => ['subscription'],
        'GET products' => ['products', 'products?low_stock=1', 'products?search=a'],
        'GET categories' => ['categories'],
        'GET orders' => ['orders', 'orders?status=paid', 'orders?payment_method=cash', 'orders?flagged=1'],
        'GET orders/my/history' => ['orders/my/history'],
        'GET transactions' => ['transactions', 'transactions?status=settlement'],
        'GET transactions/my/history' => ['transactions/my/history'],
        'GET sync/catalog' => ['sync/catalog', 'sync/catalog?since=2000-01-01'],
        'GET debts' => ['debts'],
        'GET shifts' => ['shifts'],
        'GET shifts/current' => ['shifts/current'],
        'GET customers' => ['customers'],
        'GET users' => ['users', 'users?role=kasir'],
        'GET reports/sales' => ['reports/sales', 'reports/sales?period=monthly'],
        'GET reports/stock' => ['reports/stock', 'reports/stock?low_stock=1'],
        'GET reports/forecast' => ['reports/forecast'],
        'GET insights' => ['insights'],
        'GET ai/usage-today' => ['ai/usage-today'],
    ];

    /** Sisanya: di mana isolasinya dibuktikan, atau kenapa tidak berlaku. */
    private const ELSEWHERE = [
        'POST register' => 'Auth/RegisterTest',
        'POST login' => 'Auth/LoginTest',
        'POST forgot-password' => 'Auth/ForgotPasswordTest',
        'POST reset-password' => 'Auth/ForgotPasswordTest (OTP milik user lain ditolak)',
        'GET check-tenant' => 'publik, hanya nama toko dan jumlah anggota',
        'GET media/{path}' => 'publik, nama file acak (MediaCacheTest)',
        'POST webhook/midtrans' => 'MidtransWebhookTest',
        'POST webhook/midtrans-subscription' => 'MidtransWebhookTest',
        'POST logout' => 'test_own_store_writes_never_touch_the_other_store',
        'PUT profile' => 'test_own_store_writes_never_touch_the_other_store',
        'POST subscription/initiate' => 'test_own_store_writes_never_touch_the_other_store',
        'POST subscription/cancel-pending' => 'test_own_store_writes_never_touch_the_other_store',
        'POST tenant/qris' => 'test_own_store_writes_never_touch_the_other_store',
        'DELETE tenant/qris' => 'test_own_store_writes_never_touch_the_other_store',
        'POST shifts/open' => 'test_own_store_writes_never_touch_the_other_store',
        'POST categories' => 'test_own_store_writes_never_touch_the_other_store',
        'POST products/import' => 'test_own_store_writes_never_touch_the_other_store',
        'GET products/import/template' => 'file kosong, tanpa data toko (ProductImportTest)',
        'POST users' => 'test_own_store_writes_never_touch_the_other_store',
        'POST insights/generate' => 'test_ai_prompts_only_contain_the_own_store',
        'POST ai/query' => 'test_ai_prompts_only_contain_the_own_store',
        'POST ai/predict-stock' => 'test_ai_prompts_only_contain_the_own_store',
        'POST ai/recommend' => 'test_ai_prompts_only_contain_the_own_store',
        'POST sync/orders' => 'test_sync_ignores_ids_from_the_other_store',
        'GET reports/sales/download' => 'test_exports_only_contain_the_own_store',
        'GET reports/stock/download' => 'test_exports_only_contain_the_own_store',
        'GET ai/logs' => 'khusus developer (lintas toko memang disengaja)',
        'GET ai/stats' => 'khusus developer',
        'GET dev/tenants' => 'khusus developer',
        'GET dev/tenants/{id}' => 'khusus developer',
        'PUT dev/tenants/{id}' => 'khusus developer',
        'DELETE dev/tenants/{id}' => 'khusus developer',
        'GET dev/subscriptions' => 'khusus developer',
        'PATCH dev/subscriptions/{userId}/plan' => 'khusus developer',
        'PATCH dev/subscriptions/{userId}/toggle' => 'khusus developer',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo(now()->setTime(5, 0));
        $this->withoutMiddleware(ThrottleRequests::class);
        Http::preventStrayRequests();
        Queue::fake();
        // Jangan ubah r2.key: ProductController memilih disk sekali per proses
        Storage::fake('r2');
        Storage::fake('public');
    }

    public function test_every_api_route_is_listed(): void
    {
        $registered = [];
        foreach (Route::getRoutes() as $route) {
            if (str_starts_with($route->uri(), 'api/')) {
                foreach (array_diff($route->methods(), ['HEAD']) as $method) {
                    $registered[] = $method . ' ' . substr($route->uri(), 4);
                }
            }
        }
        $listed = array_keys(self::ROUTES);
        $tested = array_keys(self::DENIED + self::UNCHANGED + self::ELSEWHERE);
        sort($registered);
        sort($listed);
        sort($tested);

        $this->assertSame($registered, $listed, 'Route baru harus masuk ROUTES.');
        $this->assertSame($listed, $tested, 'Setiap route harus punya uji isolasi atau alasannya.');
    }

    public function test_role_access_on_every_protected_route(): void
    {
        $this->mock(GroqService::class)->shouldIgnoreMissing();
        $store = $this->store('A');
        $actors = [null, 'user', 'kasir', 'admin', 'developer'];
        $developer = User::factory()->create(['tenant_id' => null, 'role' => 'developer', 'email' => User::developerEmail()]);

        foreach ($actors as $role) {
            if ($role) {
                Sanctum::actingAs($role === 'developer' ? $developer : $store[$role]);
            }
            foreach (self::ROUTES as $route => $allowed) {
                if ($allowed === self::PUBLIK) {
                    continue;
                }
                [$method, $uri] = explode(' ', $route);
                // id yang tidak ada: cukup sampai lolos middleware, tanpa efek samping
                $response = $this->json($method, '/api/' . preg_replace('/\{\w+\}/', '999999', $uri));
                $status = $response->getStatusCode();
                $label  = ($role ?? 'tamu') . ' ' . $route . ' -> ' . $status;

                if (! $role) {
                    $this->assertSame(401, $status, $label);
                } elseif (! in_array($role, $allowed, true)) {
                    $this->assertSame(403, $status, $label);
                } else {
                    $this->assertTrue($status < 500 && $status !== 401, $label);
                    // 403 karena aturan bisnis boleh, asal bukan dari pemeriksaan peran
                    if ($status === 403) {
                        $this->assertNotSame('Unauthorized. Akses ditolak.', $response->json('message'), $label);
                    }
                }
            }
        }
    }

    public function test_plain_user_cannot_reach_records_of_colleagues(): void
    {
        $store = $this->store('A');
        Sanctum::actingAs($store['user']);

        $this->getJson("/api/orders/{$store['pending']->id}")->assertForbidden();
        $this->getJson("/api/transactions/{$store['transaction']->id}")->assertForbidden();
        $this->postJson('/api/transactions', ['order_id' => $store['pending']->id])->assertForbidden();
        $this->getJson('/api/orders/my/history')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/transactions/my/history')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_ids_of_the_other_store_are_refused_and_nothing_changes(): void
    {
        $a = $this->store('A');
        $b = $this->store('B');
        $ids = fn ($value) => is_string($value) && preg_match('/\{(\w+)\}/', $value, $m)
            ? str_replace($m[0], $b[$m[1]]->id, $value)
            : $value;
        $before = $this->snapshot();

        foreach (['admin', 'kasir'] as $role) {
            Sanctum::actingAs($a[$role]);
            foreach (self::DENIED as $route => $case) {
                if (! in_array($role, self::ROUTES[$route], true)) {
                    continue;
                }
                [$status, $uri] = $case;
                $body = $case[2] ?? [];
                array_walk_recursive($body, function (&$value) use ($ids) {
                    $value = $ids($value);
                });

                $response = $this->json(explode(' ', $route)[0], '/api/' . $ids($uri), $body);

                $this->assertSame($status, $response->status(), "$role $route");
                $this->assertStringNotContainsString('RAHASIA-B', $response->getContent(), "$role $route");
            }
        }

        // Id toko lain di body dan filter untuk data toko sendiri
        Sanctum::actingAs($a['admin']);
        $this->putJson("/api/products/{$a['product']->id}", ['category_id' => $b['category']->id])->assertStatus(422);
        $this->putJson("/api/users/{$a['kasir']->id}", ['tenant_id' => $b['tenant']->id])->assertForbidden();

        $this->assertSame($before, $this->snapshot());

        foreach ([
            "products?tenant_id={$b['tenant']->id}&search=RAHASIA-B", "products?category_id={$b['category']->id}",
            "categories?tenant_id={$b['tenant']->id}&search=RAHASIA-B", "orders?user_id={$b['admin']->id}",
            "reports/stock?category_id={$b['category']->id}", 'users?search=RAHASIA-B', 'customers?search=RAHASIA-B',
        ] as $uri) {
            $response = $this->getJson('/api/' . $uri)->assertOk();
            $this->assertStringNotContainsString('RAHASIA-B', $response->getContent(), $uri);
            $this->assertCount(0, $response->json(str_starts_with($uri, 'reports') ? 'data.products' : 'data'), $uri);
        }
    }

    public function test_lists_and_totals_ignore_the_other_store(): void
    {
        $a = $this->store('A');
        $fetch = function (User $user): array {
            Sanctum::actingAs($user->fresh());
            $responses = [];
            foreach (array_merge(...array_values(self::UNCHANGED)) as $uri) {
                $responses[$uri] = $this->getJson('/api/' . $uri)->assertOk()->json();
            }

            return $responses;
        };

        $before = $fetch($a['admin']);
        $this->app['auth']->forgetGuards();
        $b = $this->store('B', orders: 2);

        foreach ($fetch($a['admin']) as $uri => $response) {
            $this->assertSame($this->unordered($before[$uri]), $this->unordered($response), $uri);
        }
        // Bukti data uji cukup peka: dilihat dari toko B, jawabannya berbeda
        $other = $fetch($b['admin']);
        foreach (['me', 'subscription', 'products', 'categories', 'orders', 'transactions', 'sync/catalog', 'debts',
            'shifts', 'shifts/current', 'customers', 'users', 'reports/sales', 'reports/stock',
            'reports/forecast', 'insights', 'ai/usage-today'] as $uri) {
            $this->assertNotSame($before[$uri], $other[$uri], $uri);
        }
    }

    public function test_own_store_writes_never_touch_the_other_store(): void
    {
        $a = $this->store('A');
        $b = $this->store('B');
        $before = $this->snapshot($b['tenant']);
        Sanctum::actingAs($a['admin']);

        // Nama, SKU, dan nomor HP sama dengan toko B tetap masuk ke toko sendiri
        $this->postJson('/api/categories', ['name' => 'Kategori RAHASIA-B'])->assertCreated();
        $csv = "Nama,SKU,Kategori,Harga Jual,Harga Modal,Stok,Minimal Stok\nBarang,SKU-B,Kategori RAHASIA-B,1000,500,3,1\n";
        $this->postJson('/api/products/import', ['file' => UploadedFile::fake()->createWithContent('p.csv', $csv)])
            ->assertCreated();
        $this->postJson('/api/users', [
            'name' => 'Baru', 'email' => 'baru@toko-a.test', 'password' => 'rahasia123',
            'password_confirmation' => 'rahasia123', 'role' => 'kasir', 'tenant_id' => $b['tenant']->id,
        ])->assertCreated()->assertJsonPath('data.tenant_id', $a['tenant']->id);
        $this->putJson('/api/profile', ['store_name' => 'Nama Baru', 'tax_enabled' => false, 'void_pin' => '654321'])->assertOk();
        $this->postJson('/api/tenant/qris', ['image' => UploadedFile::fake()->createWithContent('q.png', base64_decode(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpOIwAAAABJRU5ErkJggg=='
        ))])->assertOk();
        $this->deleteJson('/api/tenant/qris')->assertOk();
        $this->postJson("/api/shifts/{$a['shift']->id}/close", ['closing_balance' => 0])->assertOk();
        $this->postJson('/api/shifts/open', [
            'shift_name' => 'Sore', 'start_time' => '00:00', 'end_time' => '23:59', 'opening_balance' => 0,
        ])->assertCreated();
        $this->postJson('/api/subscription/initiate', ['plan' => 'pro', 'billing_cycle' => 'monthly', 'name' => 'Tes'])->assertCreated();
        $this->postJson('/api/subscription/cancel-pending')->assertOk();
        $this->postJson('/api/logout')->assertOk();

        $this->assertSame($before, $this->snapshot($b['tenant']));
    }

    public function test_sync_ignores_ids_from_the_other_store(): void
    {
        $a = $this->store('A');
        $b = $this->store('B');
        $before = $this->snapshot($b['tenant']);
        Sanctum::actingAs($a['kasir']);
        $order = fn (string $uuid, Product $product) => [
            'client_uuid' => $uuid, 'device_created_at' => now()->toIso8601String(), 'payment_method' => 'cash',
            'shift_id' => $b['shift']->id, 'created_by' => $b['kasir']->id, 'customer_phone' => $b['customer']->phone,
            'items' => [['product_id' => $product->id, 'quantity' => 1]],
        ];

        $results = $this->postJson('/api/sync/orders', ['orders' => [
            $order('22222222-2222-4222-8222-222222222222', $a['product']),
            $order('33333333-3333-4333-8333-333333333333', $b['product']),
        ]])->assertOk()->json('data.results');

        $this->assertSame(['created', 'rejected'], array_column($results, 'status'));
        $saved = Order::withoutGlobalScopes()->find($results[0]['order_id']);
        $this->assertSame(
            [$a['tenant']->id, $a['shift']->id, $a['kasir']->id],
            [$saved->tenant_id, $saved->shift_id, $saved->user_id]
        );
        $this->assertSame($a['tenant']->id, Customer::withoutGlobalScopes()->find($saved->customer_id)->tenant_id);
        $this->assertSame($before, $this->snapshot($b['tenant']));
    }

    public function test_exports_only_contain_the_own_store(): void
    {
        $a = $this->store('A');
        $this->store('B');
        Sanctum::actingAs($a['admin']);
        Excel::fake();
        $views = [];
        View::composer('reports.*', function ($view) use (&$views) {
            $views[$view->name()] = json_encode($view->getData());
        });

        foreach (['sales', 'stock'] as $report) {
            $this->get("/api/reports/$report/download?format=pdf")->assertOk();
            $this->assertStringContainsString('-A', $views["reports.$report"]);
            $this->assertStringNotContainsString('RAHASIA-B', $views["reports.$report"]);

            $this->get("/api/reports/$report/download?format=excel")->assertOk();
        }

        $today = now()->setTimezone(config('app.business_timezone'));
        foreach ([
            'laporan-penjualan-' . $today->copy()->startOfMonth()->toDateString() . '-' . $today->toDateString() . '.xlsx',
            'laporan-stok-' . $today->toDateString() . '.xlsx',
        ] as $file) {
            Excel::assertDownloaded($file, function ($export) {
                $rows = $export->collection()->toJson();

                return str_contains($rows, '-A') && ! str_contains($rows, 'RAHASIA-B') && ! str_contains($rows, 'ORD-B');
            });
        }
    }

    public function test_ai_prompts_only_contain_the_own_store(): void
    {
        $a = $this->store('A');
        $asked = [];
        $this->partialMock(GroqService::class, function ($mock) use (&$asked) {
            $mock->shouldReceive('ask')->andReturnUsing(function (...$args) use (&$asked) {
                $asked[] = implode(' ', array_slice($args, 0, 2));

                return ['text' => '[]', 'tokens_used' => 1, 'provider' => 'tes', 'model' => 'tes'];
            });
        });
        $productB = null;
        $prompts = function () use ($a, &$asked, &$productB): array {
            Sanctum::actingAs($a['admin']);
            $result = [];
            foreach (['query', 'predict-stock', 'recommend'] as $kind) {
                $id = $this->postJson("/api/ai/$kind", ['query' => 'tanya'])->assertStatus(202)->json('job_id');
                $result[$kind] = AiJob::find($id)->prompt;
            }
            $asked = [];
            $this->postJson('/api/insights/generate')->assertOk();
            $result['insight'] = $asked[0];

            return $result;
        };

        $before = $prompts();
        $this->app['auth']->forgetGuards();
        $productB = $this->store('B', orders: 2)['product'];
        $after = $prompts();

        $lines = fn (array $prompts) => array_map(
            fn ($prompt) => $this->unordered(array_map(fn ($line) => rtrim($line, ','), explode("\n", $prompt))),
            $prompts
        );
        $this->assertSame($lines($before), $lines($after));
        $this->assertStringContainsString('Produk-A', implode($after));
        $this->assertStringNotContainsString('RAHASIA-B', implode($after));

        $id = $this->postJson('/api/ai/recommend', ['query' => 'tanya', 'product_id' => $productB->id])
            ->assertStatus(202)->json('job_id');
        $this->assertStringNotContainsString('RAHASIA-B', AiJob::find($id)->prompt);
    }

    /** Abaikan urutan daftar: data seri (jumlah/waktu sama) tidak punya urutan pasti di MySQL. */
    private function unordered(mixed $value): mixed
    {
        if (! is_array($value)) {
            return $value;
        }
        $value = array_map(fn ($item) => $this->unordered($item), $value);
        if (array_is_list($value)) {
            usort($value, fn ($x, $y) => json_encode($x) <=> json_encode($y));
        }

        return $value;
    }

    /**
     * Isi satu toko. Data toko B bertanda "RAHASIA-B" dan nilainya lain,
     * supaya kebocoran terlihat baik di teks maupun di angka.
     */
    private function store(string $key, int $orders = 1): array
    {
        $mark  = $key === 'A' ? 'A' : 'RAHASIA-B';
        $price = $key === 'A' ? 10000 : 77000;
        $n     = $key === 'A' ? 1 : 2;
        $s     = [];

        $s['tenant'] = Tenant::create(['name' => "Toko-$mark", 'slug' => "toko-$n", 'void_pin' => bcrypt('123456')]);
        foreach (['admin', 'kasir', 'user'] as $role) {
            $s[$role] = User::factory()->create([
                'tenant_id' => $s['tenant']->id, 'role' => $role, 'name' => "$role-$mark",
                'subscription_plan' => $role === 'admin' ? 'pro' : 'free',
            ]);
        }
        $s['category'] = $s['tenant']->categories()->create(['name' => "Kategori $mark", 'is_active' => true]);
        $make = fn (string $name, string $sku) => $s['tenant']->products()->create([
            'category_id' => $s['category']->id, 'name' => $name, 'sku' => $sku, 'price' => $price,
            'cost' => $price / 2, 'stock' => $n, 'stock_alert' => 5, 'is_active' => true,
        ]);
        $s['product']  = $make("Produk-$mark", "SKU-" . ($key === 'A' ? 'A' : 'B'));
        $second        = $make("Kedua-$mark", "SKU2-$mark");
        $s['customer'] = Customer::create(['tenant_id' => $s['tenant']->id, 'name' => "Pembeli-$mark", 'phone' => "62812000000$n$n"]);
        $s['shift']    = Shift::create([
            'tenant_id' => $s['tenant']->id, 'user_id' => $s['admin']->id, 'shift_number' => 1,
            'shift_name' => "Shift-$mark", 'status' => 'open', 'opened_at' => now(), 'opening_balance' => $price,
        ]);

        $order = function (string $status, ?string $method = null, ?string $payStatus = 'settlement') use ($s, $second, $price, $key) {
            $order = Order::create([
                'tenant_id' => $s['tenant']->id, 'user_id' => $s['admin']->id, 'customer_id' => $s['customer']->id,
                'shift_id' => $s['shift']->id, 'order_number' => "ORD-$key-" . str()->random(8), 'status' => $status,
                'subtotal' => $price * 2, 'tax' => 0, 'total' => $price * 2,
            ]);
            foreach ([$s['product'], $second] as $product) {
                $order->items()->create([
                    'product_id' => $product->id, 'quantity' => 1, 'price' => $price,
                    'cost' => $price / 2, 'subtotal' => $price,
                ]);
            }
            if ($method) {
                Transaction::create([
                    'order_id' => $order->id, 'midtrans_order_id' => $order->order_number . '-1',
                    'status' => $payStatus, 'payment_method' => $method, 'amount' => $order->total,
                    'paid_at' => $payStatus === 'settlement' ? now() : null,
                ]);
            }

            return $order;
        };

        for ($i = 0; $i < $orders; $i++) {
            $s['paid'] = $order('paid', 'cash');
        }
        $s['pending'] = $order('pending', 'qris', 'pending');
        $s['transaction'] = $s['pending']->transactions()->first();
        $s['kasbon'] = $order('paid', 'kasbon');
        DebtPayment::create([
            'tenant_id' => $s['tenant']->id, 'customer_id' => $s['customer']->id, 'order_id' => $s['kasbon']->id,
            'user_id' => $s['admin']->id, 'amount' => 1000 * $n, 'method' => 'transfer', 'client_key' => str()->uuid(),
        ]);
        InventoryService::record($s['product']->id, $s['tenant']->id, 'restock', 1, 0, 1, null, null, $s['admin']->id, "Catatan-$mark");
        AiInsight::create(['tenant_id' => $s['tenant']->id, 'type' => 'sales', 'title' => "Wawasan-$mark", 'body' => 'x']);
        $s['job'] = AiJob::create([
            'user_id' => $s['admin']->id, 'tenant_id' => $s['tenant']->id, 'type' => 'sales_analysis',
            'query' => 'q', 'prompt' => "Prompt-$mark", 'status' => 'completed', 'response' => "Jawaban-$mark",
        ]);
        AiQueryLog::create(['user_id' => $s['admin']->id, 'type' => 'sales_analysis', 'query' => "Tanya-$mark", 'response' => 'r', 'tokens_used' => 1]);
        if ($key === 'B') {
            AiChatUsage::create(['user_id' => $s['admin']->id, 'usage_date' => now()->toDateString(), 'count' => 3]);
            Subscription::create([
                'user_id' => $s['admin']->id, 'plan' => 'pro', 'billing_cycle' => 'monthly', 'amount' => 129000,
                'status' => 'active', 'midtrans_order_id' => 'SUB-B',
            ]);
        }

        return $s;
    }

    /** Isi tabel, semua atau hanya milik satu toko. */
    private function snapshot(?Tenant $tenant = null): array
    {
        $rows = fn (string $table, ?string $column = null, $ids = null) => DB::table($table)
            ->when($tenant, fn ($q) => $q->whereIn($column, $ids))
            ->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();

        $tables = [];
        foreach (['users', 'categories', 'products', 'orders', 'shifts', 'customers', 'inventory_movements',
            'ai_insights', 'ai_jobs', 'debt_payments', 'audit_logs'] as $table) {
            $tables[$table] = $rows($table, 'tenant_id', [$tenant?->id]);
        }
        $orders = array_column($tables['orders'], 'id');

        return $tables + [
            'tenants'       => $rows('tenants', 'id', [$tenant?->id]),
            'order_items'   => $rows('order_items', 'order_id', $orders),
            'transactions'  => $rows('transactions', 'order_id', $orders),
            'subscriptions' => $rows('subscriptions', 'user_id', array_column($tables['users'], 'id')),
        ];
    }
}

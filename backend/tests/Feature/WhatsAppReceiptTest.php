<?php

namespace Tests\Feature;

use App\Exceptions\FonnteApiException;
use App\Exceptions\FonnteNetworkException;
use App\Jobs\SendWhatsAppReceipt;
use App\Models\Order;
use App\Models\Tenant;
use App\Models\User;
use App\Services\WhatsAppService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/** Issue #102: pengiriman struk ke Fonnte (dipalsukan). */
class WhatsAppReceiptTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Http::preventStrayRequests();
        config(['services.fonnte.token' => 'token-tes']);
    }

    private function order(?string $phone = '081200000001'): Order
    {
        $tenant = Tenant::create(['name' => 'Toko A', 'slug' => 'toko-a']);
        $user   = User::factory()->create(['tenant_id' => $tenant->id, 'role' => 'kasir']);

        return Order::create([
            'tenant_id' => $tenant->id, 'user_id' => $user->id, 'order_number' => 'ORD-WA',
            'status' => 'paid', 'subtotal' => 10000, 'tax' => 0, 'total' => 10000, 'customer_phone' => $phone,
        ]);
    }

    private function send(Order $order): void
    {
        (new SendWhatsAppReceipt($order->id))->handle(app(WhatsAppService::class));
    }

    public function test_receipt_goes_to_the_customer_with_the_store_name(): void
    {
        Http::fake(['api.fonnte.com/*' => Http::response(['status' => true])]);

        $this->send($this->order());

        Http::assertSent(fn ($request) => $request['target'] === '6281200000001'
            && $request->hasHeader('Authorization', 'token-tes')
            && str_contains($request['message'], 'Toko A')
            && str_contains($request['message'], 'ORD-WA'));
    }

    public function test_nothing_is_sent_without_a_number_or_a_token(): void
    {
        Http::fake();
        $order = $this->order(null);
        $this->send($order);

        $order->update(['customer_phone' => '081200000001']);
        config(['services.fonnte.token' => '']);
        $this->send($order);

        Http::assertNothingSent();
    }

    public function test_rejected_request_is_not_retried(): void
    {
        Http::fake(['api.fonnte.com/*' => Http::response(['message' => 'token salah'], 401)]);

        $this->send($this->order());

        Http::assertSentCount(1);
    }

    public function test_server_error_is_retried_by_the_queue(): void
    {
        Http::fake(['api.fonnte.com/*' => Http::response([], 503)]);

        $this->expectException(FonnteApiException::class);
        $this->send($this->order());
    }

    public function test_network_error_is_retried_by_the_queue(): void
    {
        Http::fake(fn () => throw new ConnectionException('putus'));

        $this->expectException(FonnteNetworkException::class);
        $this->send($this->order());
    }
}

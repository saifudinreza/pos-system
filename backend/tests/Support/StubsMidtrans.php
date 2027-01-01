<?php

namespace Tests\Support;

use Midtrans\MT_Tests;

require_once __DIR__ . '/midtrans_stub.php';

/** Memalsukan Midtrans. Dipasang otomatis oleh setUp/tearDown trait. */
trait StubsMidtrans
{
    protected function setUpStubsMidtrans(): void
    {
        MT_Tests::$stubHttp         = true;
        MT_Tests::$stubHttpResponse = '{"status_code":"200","token":"snap-tes"}';
        MT_Tests::$lastHttpRequest  = null;
    }

    protected function tearDownStubsMidtrans(): void
    {
        MT_Tests::$stubHttp = false;
    }
}

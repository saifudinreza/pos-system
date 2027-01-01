<?php

// Midtrans SDK punya kait uji bawaan: kalau kelas ini ada dan $stubHttp true,
// tidak ada panggilan jaringan sama sekali. Muat lewat require_once.

namespace Midtrans;

class MT_Tests
{
    public static $stubHttp = false;
    public static $stubHttpResponse;
    public static $lastHttpRequest = null;
}

<?php

namespace App\Exceptions;

/** Batas kirim struk harian tercapai. Jangan retry; pesannya aman ditampilkan ke kasir. */
class FonnteLimitException extends FonnteException
{
}

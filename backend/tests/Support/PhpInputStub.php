<?php

namespace Tests\Support;

/** Isi php://input untuk Midtrans\Notification, yang membacanya langsung. */
class PhpInputStub
{
    public $context;
    private static string $body = '';
    private int $position = 0;

    public static function with(string $body, callable $callback): mixed
    {
        self::$body = $body;
        stream_wrapper_unregister('php');
        stream_wrapper_register('php', self::class);

        try {
            return $callback();
        } finally {
            stream_wrapper_restore('php');
        }
    }

    public function stream_open(string $path): bool
    {
        return $path === 'php://input';
    }

    public function stream_read(int $count): string
    {
        $chunk = substr(self::$body, $this->position, $count);
        $this->position += strlen($chunk);

        return $chunk;
    }

    public function stream_eof(): bool
    {
        return $this->position >= strlen(self::$body);
    }

    public function stream_stat(): array
    {
        return [];
    }
}

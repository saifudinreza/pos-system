<?php

namespace Tests\Feature;

use App\Models\User;
use Database\Seeders\UserSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Tests\TestCase;

class UserSeederTest extends TestCase
{
    use RefreshDatabase;

    public function test_seeder_tidak_mereset_sandi_akun_yang_sudah_ada(): void
    {
        $this->seed(UserSeeder::class);
        User::where('email', 'nabila@gmail.com')->update(['password' => Hash::make('sandi-baru')]);

        $this->seed(UserSeeder::class);

        $user = User::where('email', 'nabila@gmail.com')->firstOrFail();
        $this->assertTrue(Hash::check('sandi-baru', $user->password));
    }
}

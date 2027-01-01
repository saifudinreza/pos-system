<?php

namespace App\Http\Controllers\Api;

use App\Models\Shift;
use App\Models\Order;
use App\Http\Controllers\Controller;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rules\Password;

class UserController extends Controller
{
    /**
     * Batas admin toko: hanya akun kasir/user di tokonya sendiri. Toko lain
     * sudah tersaring TenantScope (jadi 404); di sini dicegah menyentuh sesama
     * admin dan memberi peran di atas kasir. Developer tidak dibatasi.
     *
     * @param User|null   $target akun yang diubah (null = membuat baru)
     * @param string|null $role   peran yang akan diberikan
     */
    private function guardAdmin(?User $target, ?string $role = null): ?JsonResponse
    {
        $actor = Auth::user();
        if ($actor->role === 'developer') {
            return null;
        }

        $allowed = ['kasir', 'user'];
        if (! $actor->tenant_id
            || ($target && ($target->tenant_id !== $actor->tenant_id || ! in_array($target->role, $allowed, true)))
            || ($role !== null && ! in_array($role, $allowed, true))) {
            return response()->json(['message' => 'Admin hanya bisa mengelola akun kasir di tokonya sendiri.'], 403);
        }

        return null;
    }

    /** Hanya developer yang boleh tanpa toko. */
    private function rejectMissingStore(string $role, int|string|null $tenantId): ?JsonResponse
    {
        return $role === 'developer' || $tenantId
            ? null
            : response()->json(['message' => 'Akun selain developer wajib terhubung ke toko. Kasir ditambahkan admin toko lewat menu Pengguna.'], 422);
    }

    // =============================================================
    // INDEX, ambil semua user
    // Developer: lihat semua user lintas tenant
    // Admin: lihat user dalam tenant sendiri (via TenantScope di User model)
    // =============================================================
    public function index(Request $request): JsonResponse
    {
        $query = User::query();

        // Admin tanpa toko tidak tersaring TenantScope → jangan tampilkan apa pun
        $actor = $request->user();
        if ($actor->role !== 'developer') {
            $query->where('tenant_id', $actor->tenant_id ?? 0);
        }

        if ($request->filled('search')) {
            $query->where(function ($q) use ($request) {
                $q->where('name',  'like', '%' . $request->search . '%')
                  ->orWhere('email', 'like', '%' . $request->search . '%');
            });
        }

        if ($request->filled('role')) {
            $query->where('role', $request->role);
        }

        if ($request->filled('is_active')) {
            $query->where('is_active', filter_var($request->is_active, FILTER_VALIDATE_BOOLEAN));
        }

        $perPage = min($request->get('per_page', 10), 100);
        $users   = $query->latest()->paginate($perPage);

        return response()->json([
            'message' => 'Data user berhasil diambil.',
            'data'    => $users->map(fn($u) => $this->formatUser($u)),
            'meta'    => [
                'current_page' => $users->currentPage(),
                'per_page'     => $users->perPage(),
                'total'        => $users->total(),
                'last_page'    => $users->lastPage(),
            ],
        ], 200);
    }

    // =============================================================
    // SHOW, detail satu user
    // =============================================================
    public function show(int $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['message' => 'User tidak ditemukan.'], 404);
        }

        if (Auth::id() !== $user->id && ($blocked = $this->guardAdmin($user))) {
            return $blocked;
        }

        return response()->json([
            'message' => 'Detail user berhasil diambil.',
            'data'    => $this->formatUser($user),
        ], 200);
    }

    // =============================================================
    // STORE, buat user baru
    // POST /api/users
    // Developer: bisa buat user tanpa tenant (system user) atau assign ke tenant tertentu
    // =============================================================
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'name'                  => ['required', 'string', 'max:255'],
            'email'                 => ['required', 'string', 'email', 'unique:users'],
            'password'              => ['required', 'confirmed', Password::min(8)],
            'role'                  => ['required', Rule::in(['admin', 'kasir', 'user', 'developer'])],
            'phone'                 => ['nullable', 'string', 'max:15'],
            'is_active'             => ['sometimes', 'boolean'],
            'tenant_id'             => ['nullable', 'exists:tenants,id'],
        ]);

        if ($blocked = $this->guardAdmin(null, $validated['role'])) {
            return $blocked;
        }
        if ($request->user()->role !== 'developer') {
            $validated['tenant_id'] = $request->user()->tenant_id; // abaikan input
        }

        // Peran developer hanya untuk satu email resmi (config/kasirai.php)
        if ($blocked = $this->rejectInvalidDeveloperRole($validated['role'], $validated['email'])) {
            return $blocked;
        }

        if ($blocked = $this->rejectMissingStore($validated['role'], $validated['tenant_id'] ?? null)) {
            return $blocked;
        }

        $validated['password'] = Hash::make($validated['password']);

        // Akun baru mengikuti paket tokonya
        if ($validated['tenant_id'] ?? null) {
            $validated['subscription_plan'] = User::where('tenant_id', $validated['tenant_id'])
                ->where('role', 'admin')
                ->value('subscription_plan') ?? 'free';
        }

        $user = User::create($validated);

        return response()->json([
            'message' => 'User berhasil dibuat.',
            'data'    => $this->formatUser($user),
        ], 201);
    }

    // =============================================================
    // UPDATE, edit data user
    // =============================================================
    public function update(Request $request, int $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['message' => 'User tidak ditemukan.'], 404);
        }

        $validated = $request->validate([
            'name'      => ['sometimes', 'string', 'max:255'],
            'email'     => ['sometimes', 'string', 'email', Rule::unique('users')->ignore($id)],
            'password'  => ['sometimes', 'confirmed', Password::min(8)],
            'role'      => ['sometimes', Rule::in(['admin', 'kasir', 'user', 'developer'])],
            'phone'     => ['nullable', 'string', 'max:15'],
            'is_active' => ['sometimes', 'boolean'],
            // Hanya developer yang bisa memindahkan user antar tenant,
            // dipakai untuk memperbaiki akun yang tersangkut di tenant salah.
            'tenant_id' => ['sometimes', 'nullable', 'exists:tenants,id'],
        ]);

        // Guard: tenant_id tidak boleh diubah oleh non-developer
        if (array_key_exists('tenant_id', $validated) && Auth::user()->role !== 'developer') {
            return response()->json([
                'message' => 'Hanya developer yang bisa memindahkan user antar tenant.',
            ], 403);
        }
        if ($blocked = $this->guardAdmin($user, $validated['role'] ?? null)) {
            return $blocked;
        }

        // Peran developer hanya untuk satu email resmi, dan akun resmi itu tidak
        // boleh diturunkan perannya atau dinonaktifkan (supaya tidak terkunci sendiri)
        $newRole  = $validated['role']  ?? $user->role;
        $newEmail = $validated['email'] ?? $user->email;
        if ($blocked = $this->rejectInvalidDeveloperRole($newRole, $newEmail)) {
            return $blocked;
        }
        $newTenantId = array_key_exists('tenant_id', $validated) ? $validated['tenant_id'] : $user->tenant_id;
        if ((isset($validated['role']) || array_key_exists('tenant_id', $validated))
            && $blocked = $this->rejectMissingStore($newRole, $newTenantId)) {
            return $blocked;
        }
        if (User::isDeveloperEmail($user->email)) {
            if ($newRole !== 'developer' || ($validated['is_active'] ?? true) === false) {
                return response()->json([
                    'message' => 'Akun developer resmi tidak bisa diturunkan perannya atau dinonaktifkan.',
                ], 422);
            }
        }

        if (isset($validated['password'])) {
            $validated['password'] = Hash::make($validated['password']);
        }

        $oldTenantId = $user->tenant_id;
        $user->update($validated);

        if (array_key_exists('tenant_id', $validated) && $oldTenantId !== $validated['tenant_id']) {
            \App\Services\AuditLogService::log('tenant_moved', 'user', $user->id, [
                'tenant_id' => $oldTenantId,
            ], ['tenant_id' => $validated['tenant_id']]);
        }

        // Dinonaktifkan atau password diganti orang lain → sesi lama tidak berlaku
        if (Auth::id() !== $user->id && (! $user->is_active || isset($validated['password']))) {
            $user->tokens()->delete();
        }

        return response()->json([
            'message' => 'Data user berhasil diupdate.',
            'data'    => $this->formatUser($user->fresh()),
        ], 200);
    }

    // =============================================================
    // DESTROY, hapus permanen user
    // DELETE /api/users/{id}
    // =============================================================
    public function destroy(int $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['message' => 'User tidak ditemukan.'], 404);
        }

        if (Auth::id() === $user->id) {
            return response()->json(['message' => 'Kamu tidak bisa menghapus akun sendiri.'], 422);
        }

        if ($blocked = $this->guardAdmin($user)) {
            return $blocked;
        }

        if ($user->role === 'developer') {
            return response()->json(['message' => 'Akun developer tidak bisa dihapus melalui panel ini.'], 422);
        }

        // orders & shifts ikut terhapus (cascade) bersama user, termasuk transaksinya
        if (Order::withoutGlobalScopes()->where('user_id', $user->id)->exists()
            || Shift::withoutGlobalScopes()->where('user_id', $user->id)->exists()) {
            return response()->json([
                'message' => 'User ini punya riwayat penjualan atau shift, jadi tidak bisa dihapus. Nonaktifkan saja akunnya.',
            ], 422);
        }

        $name = $user->name;
        $user->delete();

        return response()->json(['message' => "User \"{$name}\" berhasil dihapus."], 200);
    }

    /**
     * Tolak (422) pemberian peran developer ke email selain developer resmi.
     * Satu-satunya developer ditentukan config kasirai.developer_email.
     *
     * @return JsonResponse|null 422 kalau melanggar, null kalau boleh
     */
    private function rejectInvalidDeveloperRole(?string $role, ?string $email): ?JsonResponse
    {
        if ($role === 'developer' && ! User::isDeveloperEmail($email)) {
            return response()->json([
                'message' => 'Peran developer hanya untuk akun developer resmi.',
            ], 422);
        }

        return null;
    }

    // =============================================================
    // PATCH ROLE, ganti role user secara cepat
    // PATCH /api/users/{id}/role
    // =============================================================
    public function patchRole(Request $request, int $id): JsonResponse
    {
        $validated = $request->validate([
            'role' => ['required', Rule::in(['admin', 'kasir', 'user', 'developer'])],
        ]);

        $user = User::find($id);
        if (! $user) return response()->json(['message' => 'User tidak ditemukan.'], 404);
        if (Auth::id() === $user->id) return response()->json(['message' => 'Tidak bisa mengubah role sendiri.'], 422);
        if ($blocked = $this->guardAdmin($user, $validated['role'])) return $blocked;
        if ($user->role === 'developer' && $validated['role'] !== 'developer') {
            return response()->json(['message' => 'Role developer tidak bisa diturunkan melalui panel ini.'], 422);
        }
        // Peran developer hanya untuk satu email resmi (config/kasirai.php)
        if ($blocked = $this->rejectInvalidDeveloperRole($validated['role'], $user->email)) {
            return $blocked;
        }

        if ($blocked = $this->rejectMissingStore($validated['role'], $user->tenant_id)) {
            return $blocked;
        }

        $user->update(['role' => $validated['role']]);

        \App\Services\AuditLogService::log('role_changed', 'user', $user->id, [
            'role' => $user->getOriginal('role'),
        ], ['role' => $validated['role']]);

        return response()->json([
            'message' => "Role user \"{$user->name}\" berhasil diubah menjadi {$validated['role']}.",
            'data'    => $this->formatUser($user->fresh()),
        ], 200);
    }

    // =============================================================
    // TOGGLE ACTIVE, aktifkan / nonaktifkan user
    // =============================================================
    public function toggleActive(int $id): JsonResponse
    {
        $user = User::find($id);

        if (! $user) {
            return response()->json(['message' => 'User tidak ditemukan.'], 404);
        }

        if (Auth::id() === $user->id) {
            return response()->json([
                'message' => 'Kamu tidak bisa menonaktifkan akun sendiri.',
            ], 422);
        }

        if ($blocked = $this->guardAdmin($user)) {
            return $blocked;
        }

        $user->update(['is_active' => ! $user->is_active]);
        if (! $user->is_active) {
            $user->tokens()->delete(); // langsung keluar dari semua perangkat
        }

        \App\Services\AuditLogService::log($user->is_active ? 'activated' : 'deactivated', 'user', $user->id, null, [
            'is_active' => $user->is_active,
        ]);
        $status = $user->is_active ? 'diaktifkan' : 'dinonaktifkan';

        return response()->json([
            'message' => "User berhasil {$status}.",
            'data'    => $this->formatUser($user->fresh()),
        ], 200);
    }

    // =============================================================
    // HELPER
    // =============================================================
    private function formatUser(User $user): array
    {
        return [
            'id'          => $user->id,
            'tenant_id'   => $user->tenant_id,
            'tenant_name' => $user->tenant?->name,
            'name'        => $user->name,
            'email'       => $user->email,
            'role'        => $user->role,
            'phone'       => $user->phone,
            'is_active'   => $user->is_active,
            'created_at'  => $user->created_at->wib()->format('d M Y'),
        ];
    }
}

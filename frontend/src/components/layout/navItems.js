// ============================================================
// navItems, satu daftar menu untuk Sidebar (desktop) dan
// BottomNav + lembar "Lainnya" (HP). `roles` = siapa yang boleh melihat.
// ============================================================

import {
  LayoutDashboard, MonitorCheck, QrCode, Package, Tag, ClipboardList,
  CreditCard, TrendingUp, Users, UsersRound, UserCircle, BrainCircuit, Building2, NotebookPen,
} from "lucide-react";

export const NAV_GROUPS = [
  {
    label: "Utama",
    items: [
      { href: "/dashboard", Icon: LayoutDashboard, label: "Dashboard", roles: ["admin", "kasir", "developer"] },
      { href: "/kasir",     Icon: MonitorCheck,    label: "Kasir",     roles: ["admin", "kasir", "developer"] },
    ],
  },
  {
    label: "Manajemen",
    items: [
      { href: "/products",     Icon: Package,       label: "Produk",    roles: ["admin", "kasir", "developer"] },
      { href: "/categories",   Icon: Tag,           label: "Kategori",  roles: ["admin", "kasir", "developer"] },
      { href: "/orders",       Icon: ClipboardList, label: "Pesanan",   roles: ["admin", "kasir", "developer"] },
      { href: "/transactions", Icon: CreditCard,    label: "Transaksi", roles: ["admin", "kasir", "developer"] },
      { href: "/kasbon",       Icon: NotebookPen,   label: "Kasbon",    roles: ["admin", "kasir", "developer"] },
    ],
  },
  {
    label: "Laporan & Admin",
    items: [
      { href: "/reports",       Icon: TrendingUp,   label: "Laporan",       roles: ["admin", "developer"] },
      { href: "/customers",     Icon: UsersRound,   label: "Pelanggan",     roles: ["admin", "developer"] },
      { href: "/ai-monitoring", Icon: BrainCircuit, label: "AI Monitoring", roles: ["developer"] },
      { href: "/users",         Icon: Users,        label: "Pengguna",      roles: ["admin", "developer"] },
    ],
  },
  {
    label: "Akun",
    items: [
      { href: "/qris",    Icon: QrCode,     label: "QRIS Toko",          roles: ["admin", "developer"] },
      { href: "/profile", Icon: UserCircle, label: "Profil & Langganan", roles: ["admin", "kasir", "user", "developer"] },
    ],
  },
  {
    label: "Developer",
    items: [
      { href: "/dev/subscriptions", Icon: CreditCard, label: "Subscriptions", badge: "DEV", roles: ["developer"] },
      { href: "/dev/tenants",       Icon: Building2,  label: "Manage Tenant", badge: "DEV", roles: ["developer"] },
    ],
  },
];

/** Grup menu yang boleh dilihat peran ini (grup kosong dibuang). */
export const navFor = (role) =>
  NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) }))
    .filter((g) => g.items.length > 0);

/** Menu aktif: halaman itu sendiri atau sub-halamannya (/orders/5 → Pesanan). */
export const isActivePath = (pathname, href) => pathname === href || pathname.startsWith(href + "/");

// ============================================================
// LandingFooter, footer landing page dan halaman legal (LegalPage.jsx)
// Membawa landingRoot sendiri supaya font dan warnanya benar di luar landing.
// Kontak dikonfigurasi di src/lib/contact.js.
// ============================================================

import Link from "next/link";
import LogoMark from "@/components/brand/LogoMark";
import { CONTACT, waLink } from "@/lib/contact";
import { container, landingRoot } from "./theme";

const LINK_GROUPS = [
  {
    title: "Produk",
    links: [
      { label: "Fitur",       href: "/#fitur" },
      { label: "Harga",       href: "/#harga" },
      { label: "Tanya jawab", href: "/#faq" },
    ],
  },
  {
    title: "Kontak",
    links: [
      { label: CONTACT.email, href: `mailto:${CONTACT.email}` },
      { label: "WhatsApp",    href: waLink("Halo, saya ingin bertanya tentang SiKasirAI"), external: true },
      { label: "Instagram",   href: CONTACT.instagram, external: true },
    ],
  },
  {
    title: "Legal",
    links: [
      { label: "Kebijakan Privasi",  href: "/kebijakan-privasi" },
      { label: "Syarat & Ketentuan", href: "/syarat-ketentuan" },
    ],
  },
];

export default function LandingFooter() {
  return (
    <footer className={`${landingRoot} !bg-lp-night !text-lp-mist`}>
      <div className={`${container} grid gap-9 py-12 sm:grid-cols-3 lg:grid-cols-[2fr_1fr_1fr_1fr]`}>
        <div className="sm:col-span-3 lg:col-span-1">
          <div className="flex items-center gap-3 font-lp text-[23px] font-bold text-lp-cream">
            <LogoMark size={38} title="" aria-hidden="true" />
            SiKasirAI
          </div>
          <p className="mt-3.5 max-w-[25em]">Kasir yang ngerti bisnis kamu. Dibuat untuk warung, kafe, dan toko di Indonesia.</p>
        </div>
        {LINK_GROUPS.map((group) => (
          <div key={group.title}>
            <h2 className="mb-1.5 font-lp text-lg font-bold text-lp-cream">{group.title}</h2>
            <ul>
              {group.links.map((link) => (
                <li key={link.label}>
                  <Link
                    href={link.href}
                    {...(link.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className="inline-block break-words py-2 transition-colors hover:text-lp-sun"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className={container}>
        <div className="flex flex-wrap justify-between gap-x-8 gap-y-1 border-t border-lp-line-dark py-5 text-[15px]">
          <p>© {new Date().getFullYear()} SiKasirAI by Saifudin Reza.</p>
          <p>Pembayaran langganan diproses lewat Midtrans.</p>
        </div>
      </div>
    </footer>
  );
}

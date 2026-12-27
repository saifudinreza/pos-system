// LandingFooter, footer landing & halaman legal.
// Kontak dipusatkan di src/lib/contact.js.

import Link from "next/link";
import LogoMark from "@/components/brand/LogoMark";
import { CONTACT, waLink } from "@/lib/contact";
import "./landing.css";

export default function LandingFooter() {
  return (
    <div className="lp">
      <footer className="ft">
        <div className="w">
          <span className="logo"><LogoMark size={34} />SiKasirAI</span>
          <nav className="ln" aria-label="Tautan footer">
            <Link href="/#fitur">Fitur</Link>
            <Link href="/#harga">Harga</Link>
            <Link href="/#faq">FAQ</Link>
            <Link href="/kebijakan-privasi">Kebijakan Privasi</Link>
            <Link href="/syarat-ketentuan">Syarat &amp; Ketentuan</Link>
          </nav>
          <nav className="ln" aria-label="Kontak">
            <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a>
            <a href={waLink("Halo, saya ingin bertanya tentang SiKasirAI")} target="_blank" rel="noopener noreferrer">WhatsApp</a>
            <a href={CONTACT.instagram} target="_blank" rel="noopener noreferrer">Instagram</a>
          </nav>
          <div className="cr">
            <span>© {new Date().getFullYear()} SiKasirAI by Saifudin Reza. All rights reserved.</span>
            <span>Pembayaran langganan diproses lewat Midtrans.</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

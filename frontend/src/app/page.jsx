// ============================================================
// page.jsx, Landing Page SiKasirAI
//
// Urutan: Hero (kasir yang bisa dicoba) -> Satu hari di toko (fitur) ->
// Asisten AI -> Harga -> FAQ -> Ajakan daftar -> Footer.
//
// Gaya landing (warna lp-*, font Gabarito) terpisah dari aplikasi, lihat
// components/landing/theme.js. Hanya section yang interaktif memakai
// "use client"; sisanya Server Component.
// ============================================================

import LandingNavbar      from "@/components/landing/LandingNavbar";
import HeroSection        from "@/components/landing/HeroSection";
import BackendWarmup      from "@/components/landing/BackendWarmup";
import DaySection         from "@/components/landing/DaySection";
import AISpotlightSection from "@/components/landing/AISpotlightSection";
import PricingSection     from "@/components/landing/PricingSection";
import FAQSection         from "@/components/landing/FAQSection";
import CTASection         from "@/components/landing/CTASection";
import LandingFooter      from "@/components/landing/LandingFooter";
import { landingRoot }    from "@/components/landing/theme";

export default function HomePage() {
  return (
    <div className={landingRoot}>
      {/* Bangunkan backend Render di latar belakang (tanpa tampilan) */}
      <BackendWarmup />
      <LandingNavbar />
      <main>
        <HeroSection />
        <DaySection />
        <AISpotlightSection />
        <PricingSection />
        <FAQSection />
        <CTASection />
      </main>
      <LandingFooter />
    </div>
  );
}

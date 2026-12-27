// ============================================================
// page.jsx, Landing Page SiKasirAI
//
// Urutan: Hero → Masalah → Fitur → AI → Harga → FAQ → Ajakan → Footer.
// Gaya ada di components/landing/landing.css, semuanya di bawah class .lp.
//
// Catatan teknis:
//  - Server Component; section yang interaktif adalah client component.
//  - Section di bawah lipatan (below the fold) di-LAZY LOAD via
//    next/dynamic agar initial load tetap ringan. Tetap SSR
//    (ssr default true) supaya SEO & first paint aman.
//  - Hero dimuat eager karena langsung terlihat.
// ============================================================

import dynamic from "next/dynamic";
import "@/components/landing/landing.css";

import LandingNavbar from "@/components/landing/LandingNavbar";
import HeroSection   from "@/components/landing/HeroSection";
import BackendWarmup from "@/components/landing/BackendWarmup";

// Skeleton ringan sebagai placeholder saat chunk section dimuat
const SectionFallback = () => (
  <div className="max-w-6xl mx-auto px-6 py-20">
    <div className="skeleton h-10 w-2/3 max-w-md mb-6" />
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton h-40 w-full" />
      ))}
    </div>
  </div>
);

// --- Section bawah-fold: lazy-loaded ---
const ProblemSection     = dynamic(() => import("@/components/landing/ProblemSection"),     { loading: SectionFallback });
const FeaturesSection    = dynamic(() => import("@/components/landing/FeaturesSection"),    { loading: SectionFallback });
const AISpotlightSection = dynamic(() => import("@/components/landing/AISpotlightSection"), { loading: SectionFallback });
const PricingSection     = dynamic(() => import("@/components/landing/PricingSection"),     { loading: SectionFallback });
const FAQSection         = dynamic(() => import("@/components/landing/FAQSection"),         { loading: SectionFallback });
const CTASection         = dynamic(() => import("@/components/landing/CTASection"));
const LandingFooter      = dynamic(() => import("@/components/landing/LandingFooter"));

export default function HomePage() {
  return (
    <main className="lp">
      {/* Bangunkan backend Render di latar belakang (tanpa tampilan) */}
      <BackendWarmup />
      <LandingNavbar />
      <HeroSection />
      <ProblemSection />
      <FeaturesSection />
      <AISpotlightSection />
      <PricingSection />
      <FAQSection />
      <CTASection />
      <LandingFooter />
    </main>
  );
}

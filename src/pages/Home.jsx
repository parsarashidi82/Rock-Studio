import { useEffect } from "react";
import Navbar from "@/components/layouts/Navbar";
import Hero from "@/components/features/Hero/Hero";
import Statement from "@/components/features/Statement/Statement";
import OurStory from "@/components/features/Story/OurStory";
import Work from "@/components/features/Work/Work";
import Contact from "@/components/features/Contact/Contact";
import { resetSeo } from "@/lib/seo";

/**
 * صفحه اصلی استودیو رُک (Home Page Orchestrator).
 * نوار ناوبری خارج از تگ معنایی <main> قرار دارد و لینک رد شدن سریع (Skip Link) برای کاربران کیبورد فراهم است.
 */
export default function Home() {
  useEffect(() => {
    resetSeo();
  }, []);

  return (
    <>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <Navbar />
      <main id="main-content">
        <Hero />
        <Statement />
        <OurStory />
        <Work />
        <Contact />
      </main>
    </>
  );
}

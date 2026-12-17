"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Language = "np" | "en";

type SiteNavbarProps = {
  language: Language;
  onLanguageChange: (language: Language) => void;
  labels: {
    problem: string;
    solution: string;
    features: string;
    flow: string;
    cta: string;
  };
};

export default function SiteNavbar({
  language,
  onLanguageChange,
  labels,
}: SiteNavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const closeOnWideScreen = () => {
      if (window.innerWidth >= 768) setMenuOpen(false);
    };
    window.addEventListener("resize", closeOnWideScreen);
    return () => window.removeEventListener("resize", closeOnWideScreen);
  }, []);

  const items = [
    { href: "#problem", label: labels.problem },
    { href: "#solution", label: labels.solution },
    { href: "#features", label: labels.features },
    { href: "#how-it-works", label: labels.flow },
  ];

  return (
    <header className="site-header">
      <nav className="nav-shell" aria-label="Primary navigation">
        <Link
          className="brand"
          href="#top"
          aria-label={language === "np" ? "खेती लेन्स गृहपृष्ठ" : "Kheti Lens home"}
        >
          <span className="brand-leaf" aria-hidden="true">
            <i />
            <i />
          </span>
          <span className="brand-name">
            {language === "np" ? "खेती" : "Kheti"}{" "}
            <b>{language === "np" ? "लेन्स" : "Lens"}</b>
          </span>
        </Link>

        <div className="desktop-navigation">
          {items.map((item) => (
            <Link key={item.href} href={item.href}>{item.label}</Link>
          ))}
        </div>

        <div className="nav-actions">
          <div className="language-toggle" aria-label="Choose language">
            <button
              type="button"
              className={language === "np" ? "active" : ""}
              aria-pressed={language === "np"}
              onClick={() => onLanguageChange("np")}
            >
              नेपाली
            </button>
            <button
              type="button"
              className={language === "en" ? "active" : ""}
              aria-pressed={language === "en"}
              onClick={() => onLanguageChange("en")}
            >
              EN
            </button>
          </div>
          <Link className="nav-cta" href="#how-it-works">
            {labels.cta}
            <span aria-hidden="true">→</span>
          </Link>
          <button
            className="menu-button"
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span />
            <span />
          </button>
        </div>

        <div
          id="mobile-navigation"
          className={`mobile-navigation ${menuOpen ? "is-open" : ""}`}
        >
          {items.map((item) => (
            <Link key={item.href} href={item.href} onClick={() => setMenuOpen(false)}>
              {item.label}
            </Link>
          ))}
          <Link className="mobile-nav-cta" href="#how-it-works" onClick={() => setMenuOpen(false)}>
            {labels.cta}
          </Link>
        </div>
      </nav>
    </header>
  );
}

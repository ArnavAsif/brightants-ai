import React from "react";

export function HeroSection() {
  return (
    <section id="hero-section" className="hero-wrapper" data-testid="hero-section">
      <h1 id="hero-title" className="hero-heading">
        Launch Faster With Our Platform
      </h1>
      <p className="hero-subtitle">Trusted by global engineering teams.</p>
      <button id="hero-cta" data-testid="hero-cta" className="btn-primary">
        Get Started
      </button>
    </section>
  );
}

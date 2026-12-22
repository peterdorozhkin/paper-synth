import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/Logo";
import { TemplateSheet } from "@/components/TemplateSheet";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Page template — paper synth",
  description:
    "Printable paper synth page template: 8 × 16 or 8 × 32 grid with BPM, SWING, STEPS and PATCH config fields.",
};

export default function TemplatePage() {
  return (
    <div className="template-page">
      <header className="template-top no-print">
        <Link href="/" className="template-back">
          <ArrowLeft size={15} />
          Back to studio
        </Link>
        <div className="template-brand">
          <Logo size={22} />
          <span>paper synth</span>
        </div>
        <div className="template-top-right">
          <span className="template-top-note">PAGE TEMPLATE · A4</span>
          <ThemeToggle compact />
        </div>
      </header>

      <div className="template-heading no-print">
        <p className="eyebrow">PRINT · A4 · B&amp;W OR COLOR</p>
        <h1>A page for your notebook.</h1>
        <p>
          Pick 16 or 32 steps, print it and fill it in by hand. The scanner understands both
          the printed template and a hand-drawn grid in a regular squared notebook.
        </p>
      </div>

      <TemplateSheet />
    </div>
  );
}

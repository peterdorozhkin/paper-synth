import { pageMetadata } from "@/lib/site";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/Logo";
import { TemplateSheet } from "@/components/TemplateSheet";
import { ThemeToggle } from "@/components/ThemeToggle";

export const metadata = pageMetadata(
  "/template/",
  "Printable Drum Sequencer Grid — 8, 16 or 32 Steps | Paper Synth",
  "Print a free A4 beat grid, fill in your kick, snare and hi-hat patterns, then scan the sheet with Paper Synth to play or export your beat.",
);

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
          <span>paper synth.</span>
        </div>
        <div className="template-top-right">
          <span className="template-top-note">PAGE TEMPLATE · A4</span>
          <ThemeToggle compact />
        </div>
      </header>

      <div className="template-heading no-print">
        <p className="eyebrow">PRINT · A4 · B&amp;W OR COLOR</p>
        <h1>Printable drum sequencer grid.</h1>
        <p>
          Pick 8, 16 or 32 steps, print it and fill it in by hand. The scanner understands both
          the printed template and a hand-drawn grid in a regular squared notebook.
        </p>
      </div>

      <TemplateSheet />
    </div>
  );
}

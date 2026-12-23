"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Palette } from "lucide-react";
import { Logo } from "./Logo";
import { TemplateSheet } from "./TemplateSheet";
import { ThemeToggle } from "./ThemeToggle";

const SKIN_KEY = "papersynth.knob-skin.v1";

export function TemplateStudio() {
  const [winter, setWinter] = useState(true);
  useEffect(() => { try { setWinter(localStorage.getItem(SKIN_KEY) !== "classic"); } catch { /* use Winter */ } }, []);
  const toggle = () => {
    const next = !winter;
    setWinter(next);
    try { localStorage.setItem(SKIN_KEY, next ? "silver" : "classic"); } catch { /* session only */ }
  };
  return (
    <div className="template-page app" data-knob-skin={winter ? "silver" : "classic"}>
      <header className="template-top no-print">
        <Link href="/" className="template-back" aria-label="Back to studio"><ArrowLeft size={15} /><span>Back to studio</span></Link>
        <div className="template-brand"><Logo className="brand-name" /></div>
        <div className="template-top-right">
          <button type="button" className="top-link header-skin" aria-label={`Switch instrument theme to ${winter ? "Summer" : "Winter"}`} onClick={toggle}>
            <Palette size={15} aria-hidden="true" /><span>{winter ? "Winter" : "Summer"}</span>
          </button>
          <ThemeToggle compact />
        </div>
      </header>
      <div className="template-heading no-print">
        <p className="eyebrow">PAPER SYNTH / PRINTABLE TEMPLATES</p>
        <h1>Draw a beat. <span>Write a song.</span></h1>
        <p>Print one pattern or a page of numbered patterns. Fill the cells by hand, write the tempo and song order, then scan it into Paper Synth.</p>
      </div>
      <TemplateSheet />
    </div>
  );
}

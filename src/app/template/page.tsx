import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/Logo";
import { TemplateSheet } from "@/components/TemplateSheet";

export const metadata: Metadata = {
  title: "Шаблон страницы — paper synth",
  description:
    "Печатный шаблон страницы для paper synth: сетка 8 × 16 или 8 × 32, поля конфига BPM, SWING, STEPS и PATCH.",
};

export default function TemplatePage() {
  return (
    <div className="template-page">
      <header className="template-top no-print">
        <Link href="/" className="template-back">
          <ArrowLeft size={15} />
          В студию
        </Link>
        <div className="template-brand">
          <Logo size={22} />
          <span>paper synth</span>
        </div>
        <span className="template-top-note">ШАБЛОН СТРАНИЦЫ · A4</span>
      </header>

      <div className="template-heading no-print">
        <p className="eyebrow">ПЕЧАТЬ · A4 · Ч/Б И ЦВЕТ</p>
        <h1>Страница для тетради.</h1>
        <p>
          Выберите 16 или 32 шага, распечатайте и заполните от руки. Сканер понимает и
          распечатанный шаблон, и такую же сетку, нарисованную в обычной тетради в клетку.
        </p>
      </div>

      <TemplateSheet />
    </div>
  );
}

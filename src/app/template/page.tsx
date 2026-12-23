import { pageMetadata } from "@/lib/site";
import { TemplateStudio } from "@/components/TemplateStudio";

export const metadata = pageMetadata(
  "/template/",
  "Printable Drum Sequencer & Song Template — 4 to 64 Steps | Neon Tibet",
  "Print a free A4 live pattern or song template with 4–64 steps, fill the drum grid and write song order, then scan it with Paper Synth.",
);

export default function TemplatePage() {
  return <TemplateStudio />;
}

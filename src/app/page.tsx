import { Studio } from "@/components/Studio";
import { origin, pageMetadata } from "@/lib/site";

const description = "Make beats with a free online drum machine and virtual drum synth. Scan a hand-drawn beat, edit your rhythm and export a WAV loop or MIDI file.";
export const metadata = pageMetadata("/", "Paper Synth — Online Drum Machine, Beat Scanner & WAV/MIDI Export", description);

const app = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Paper Synth",
  url: origin + "/",
  description,
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Web browser",
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
  featureList: ["Hand-drawn beat scanner", "Eight-voice drum synthesizer", "Step sequencer", "WAV and MIDI export"],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(app).replace(/</g, "\\u003c") }} />
      <Studio />
    </>
  );
}

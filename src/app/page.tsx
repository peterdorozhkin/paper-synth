import { Studio } from "@/components/Studio";
import { origin, pageMetadata } from "@/lib/site";

const description = "Generate drum beats online for free, edit the pattern or scan a hand-drawn rhythm. Export a loop or full song as editable MIDI or stereo WAV.";
export const metadata = pageMetadata("/", "Free Online Beat Generator & Drum Machine with MIDI Export | Neon Tibet", description);

const app = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Neon Tibet",
  alternateName: "Paper Synth",
  url: origin + "/",
  description,
  applicationCategory: "MultimediaApplication",
  operatingSystem: "Web browser",
  offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
  featureList: ["Random drum pattern and song generator", "Hand-drawn beat scanner", "Eight-voice drum synthesizer", "Step sequencer", "WAV and MIDI export"],
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(app).replace(/</g, "\\u003c") }} />
      <Studio />
    </>
  );
}

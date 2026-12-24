import type { Metadata } from "next";
import { SongsLibrary } from "@/components/SongsLibrary";

export const metadata: Metadata = {
  title: "Songs | Neon Tibet",
  description: "Your local Neon Tibet song collection.",
  robots: { index: false, follow: false },
};

export default function SongsPage() {
  return <SongsLibrary />;
}

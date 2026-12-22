import type { Metadata } from "next";

export const origin = (process.env.NEXT_PUBLIC_SITE_URL || "https://paper-synth.pages.dev").replace(/\/$/, "");
export const instagram = "https://www.instagram.com/petya_dorozhkin/";

export function pageMetadata(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Neon Tibet",
      locale: path === "/ru/" ? "ru_RU" : "en_US",
      url: path,
      title,
      description,
      images: [{ url: "/demo-song.png", alt: "Hand-drawn drum patterns with tempo and song order" }],
    },
    twitter: { card: "summary_large_image", title, description, images: ["/demo-song.png"] },
  };
}

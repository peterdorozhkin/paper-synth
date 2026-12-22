import type { Metadata } from "next";

export const origin = "https://paper-synth.nicekestrel128.chatgpt.site";
export const instagram = "https://www.instagram.com/petya_dorozhkin/";

export function pageMetadata(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "Paper Synth",
      locale: path === "/ru/" ? "ru_RU" : "en_US",
      url: path,
      title,
      description,
      images: [{ url: "/demo-song.png", alt: "Hand-drawn drum patterns with tempo and song order" }],
    },
    twitter: { card: "summary_large_image", title, description, images: ["/demo-song.png"] },
  };
}

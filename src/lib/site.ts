import type { Metadata } from "next";

export const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
export const origin = (process.env.NEXT_PUBLIC_SITE_URL || "https://paper-synth.nicekestrel128.chatgpt.site").replace(/\/$/, "");
export const withBasePath = (path: string) => basePath + path;
export const instagram = "https://www.instagram.com/petya_dorozhkin/";

export function pageMetadata(path: string, title: string, description: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: origin + path },
    openGraph: {
      type: "website",
      siteName: "Paper Synth",
      locale: path === "/ru/" ? "ru_RU" : "en_US",
      url: origin + path,
      title,
      description,
      images: [{ url: origin + "/demo-song.png", alt: "Hand-drawn drum patterns with tempo and song order" }],
    },
    twitter: { card: "summary_large_image", title, description, images: [origin + "/demo-song.png"] },
  };
}

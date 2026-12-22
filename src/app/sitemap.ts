import type { MetadataRoute } from "next";
import { origin } from "@/lib/site";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/template/", "/ru/"].map(path => ({ url: origin + path }));
}

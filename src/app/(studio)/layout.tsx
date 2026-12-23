import { Studio } from "@/components/Studio";
import type { ReactNode } from "react";

/** Keep the audio engine and both instruments mounted across their routes. */
export default function StudioLayout({children}: {children: ReactNode}) {
  return <>{children}<Studio/></>;
}

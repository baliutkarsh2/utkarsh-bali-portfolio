import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { display, text } from "@/lib/fonts";
import { MOTION_BOOT_SCRIPT } from "@/lib/motion";
import { GROUND, THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const title = "Utkarsh Bali";
const description =
  "building AI agents + AI research at Purdue. prev Recurly, QualGent (YC X25), cofounded Checkpoint";

export const metadata: Metadata = {
  metadataBase: new URL("https://ubali.dev"),
  title,
  description,
  alternates: { canonical: "/" },
  openGraph: { type: "website", url: "/", siteName: title, title, description },
  twitter: { card: "summary_large_image", creator: "@ubali07" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: GROUND.light },
    { media: "(prefers-color-scheme: dark)", color: GROUND.dark },
  ],
  colorScheme: "light dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${display.variable} ${text.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: MOTION_BOOT_SCRIPT + THEME_BOOT_SCRIPT,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}

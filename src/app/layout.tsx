import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import "./paper.css";
import "./resolution.css";
import "@/components/showcase/edition.css";
import "./casebook.css";
import "./district.css";
import { Providers } from "@/components/providers";
import { cn } from "@/lib/utils";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans-civic",
  display: "swap",
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-devanagari",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-mono-civic",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_BASE_URL || "http://localhost:3000"
  ),
  title: "NivaranOS — Policy-Governed Grievance Redressal",
  description:
    "Multilingual voice and text civic grievance intake, deterministic policy routing, cross-language RAG, and auditable dispatch for Nanded District.",
  openGraph: {
    title: "NivaranOS — Policy-Governed Grievance Redressal",
    description:
      "Multilingual voice and text civic grievance intake, deterministic policy routing, cross-language RAG, and auditable dispatch.",
    type: "website",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "NivaranOS — Nanded District Civic Grievance Redressal Demo",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "NivaranOS — Policy-Governed Grievance Redressal",
    description:
      "Multilingual civic grievance intake, policy-governed routing, and auditable dispatch.",
    images: ["/opengraph-image"],
  },
};

export const viewport: Viewport = {
  themeColor: "#FAF9F6",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={cn(
        inter.variable,
        notoDevanagari.variable,
        jetbrainsMono.variable
      )}
    >
      <body className="min-h-svh overflow-x-clip bg-[var(--bg-canvas)] font-sans text-[var(--ink-primary)] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

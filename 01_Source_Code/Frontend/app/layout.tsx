import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./paper.css";
import "./resolution.css";
import "@/components/showcase/edition.css";
import "./casebook.css";
import "./district.css";
import "./rule-book.css";
import "./desk-notes.css";
import { Providers } from "@/components/providers";
import { cn } from "@/lib/utils";

const interCore = localFont({
  src: "./fonts/inter-core.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["Inter Fallback"],
  variable: "--_font-inter-core",
  declarations: [
    { prop: "font-family", value: "Inter" },
    { prop: "unicode-range", value: "U+20-7E, U+B7, U+D7, U+2013-2014, U+2019, U+2026" },
  ],
});

const interExt = localFont({
  src: "./fonts/inter-ext.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--_font-inter-ext",
  declarations: [
    { prop: "font-family", value: "Inter" },
    {
      prop: "unicode-range",
      value:
        "U+A7, U+A9, U+B1, U+2018, U+201C-201D, U+2022, U+2039-203A, U+2191, U+2193, U+2212, U+FEFF",
    },
  ],
});

const notoDevanagariCore = localFont({
  src: "./fonts/noto-deva-core.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["Noto Sans Devanagari Fallback"],
  variable: "--_font-deva-core",
  declarations: [
    { prop: "font-family", value: "Noto Sans Devanagari" },
    {
      prop: "unicode-range",
      value:
        "U+901-903, U+905-90A, U+90F-911, U+913-918, U+91A-928, U+92A-933, U+935-939, U+93C, U+93E-943, U+945, U+947-949, U+94B-94D, U+200C-200D",
    },
  ],
});

const notoDevanagariExt = localFont({
  src: "./fonts/noto-deva-ext.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--_font-deva-ext",
  declarations: [
    { prop: "font-family", value: "Noto Sans Devanagari" },
    {
      prop: "unicode-range",
      value:
        "U+900, U+904, U+90B-90E, U+912, U+919, U+929, U+934, U+93A-93B, U+93D, U+944, U+946, U+94A, U+94E-97F, U+20B9, U+25CC, U+A830",
    },
  ],
});

const jetbrainsMonoCore = localFont({
  src: "./fonts/jetbrains-mono-core.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: true,
  adjustFontFallback: false,
  fallback: ["JetBrains Mono Fallback"],
  variable: "--_font-mono-core",
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    { prop: "unicode-range", value: "U+20-7E, U+B7, U+2013-2014, U+2026" },
  ],
});

const jetbrainsMonoExt = localFont({
  src: "./fonts/jetbrains-mono-ext.woff2",
  weight: "400 700",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  variable: "--_font-mono-ext",
  declarations: [
    { prop: "font-family", value: "JetBrains Mono" },
    {
      prop: "unicode-range",
      value:
        "U+A7, U+A9, U+B1, U+D7, U+2018-2019, U+201C-201D, U+2022, U+2039-203A, U+2191, U+2193, U+2212, U+FEFF",
    },
  ],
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
        interCore.variable,
        interExt.variable,
        notoDevanagariCore.variable,
        notoDevanagariExt.variable,
        jetbrainsMonoCore.variable,
        jetbrainsMonoExt.variable
      )}
    >
      <body className="min-h-svh overflow-x-clip bg-[var(--bg-canvas)] font-sans text-[var(--ink-primary)] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

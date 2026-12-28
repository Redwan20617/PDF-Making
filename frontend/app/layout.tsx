import { GeistSans } from "geist/font/sans";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Footer } from "@/components/footer";
import { Header } from "@/components/header";
import { StartUp, WaitForCode } from "@/components/start-up";
import { Toaster } from "@/components/ui/toast";
import { BANGLA, BRAND, SITE_URL, TAGLINE } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: `${BRAND}: ${TAGLINE}`, template: `%s | ${BRAND}` },
  description: "Edit, merge, split and convert PDFs in your browser, without uploading them. AI tools are on the way.",
  openGraph: { siteName: BRAND, type: "website" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={BANGLA ? "bn" : "en"} className={GeistSans.variable}>
      <head>
        {process.env.PAGE_CSP ? <meta httpEquiv="Content-Security-Policy" content={process.env.PAGE_CSP} /> : null}
        <WaitForCode />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a href="#main" className="sr-only z-50 rounded-control bg-brand-600 px-4 py-2 text-white focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>
        <Header />
        <StartUp />
        <main id="main" className="flex-1">
          {children}
        </main>
        <Footer />
        <Toaster />
      </body>
    </html>
  );
}

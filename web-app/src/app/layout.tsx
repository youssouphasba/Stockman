import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";
import OfflineBanner from "../components/OfflineBanner";
import ServiceWorkerRegistration from "../components/ServiceWorkerRegistration";
import { Analytics } from "@vercel/analytics/react";
import { Inter } from "next/font/google";

const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F1F5F9",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://app.stockman.pro"),
  title: {
    default: "Stockman - Back-Office Enterprise",
    template: "%s | Stockman",
  },
  description: "Le back-office web pour business : stock, caisse, comptabilité, CRM. Plan Enterprise - essai gratuit 1 mois.",
  manifest: "/manifest.json",
  icons: {
    apple: "/apple-touch-icon.png",
    icon: [{ url: "/icon.png", type: "image/png" }],
  },
  openGraph: {
    siteName: "Stockman",
    locale: "fr_FR",
    type: "website",
  },
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={inter.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var t='light';try{var s=localStorage.getItem('stockman_theme');if(s==='dark'||s==='light')t=s;var l=localStorage.getItem('stockman_language');if(l){document.documentElement.lang=l;document.documentElement.dir=l==='ar'?'rtl':'ltr'}}catch(e){}document.documentElement.setAttribute('data-theme',t)})()`,
          }}
        />
      </head>
      <body className="antialiased">
        <Providers>
          <ServiceWorkerRegistration />
          <OfflineBanner />
          {children}
        </Providers>
        <Analytics />
      </body>
    </html>
  );
}

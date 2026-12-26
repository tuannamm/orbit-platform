import { getLocale } from "@/lib/i18n/server";
import { MessagesProvider } from "@/lib/i18n/provider";
import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";

const vietnam = Be_Vietnam_Pro({
  variable: "--font-vietnam",
  subsets: ["latin", "vietnamese"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Orbit",
  description: "Time, money, and knowledge in one place",
  appleWebApp: { capable: true, title: "Orbit" },
  robots: { index: false },
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f5" },
    { media: "(prefers-color-scheme: dark)", color: "#101514" },
  ],
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  return (
    <html lang={locale} className={`${vietnam.variable} antialiased`}>
      <body className="min-h-dvh font-sans"><MessagesProvider locale={locale}>{children}</MessagesProvider></body>
    </html>
  );
}

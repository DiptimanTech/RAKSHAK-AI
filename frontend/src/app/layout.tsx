
import type { Metadata, Viewport } from "next";
import { SessionPresence } from "../components/auth/SessionPresence";
import "./globals.css";
import "./portal.css";

export const metadata: Metadata = {
  title: "RAKSHAK AI",
  icons: {
    icon: { url: "/logo/raksha-ai-logo.svg", type: "image/svg+xml", sizes: "any" },
  },

  description:
    "Experience intelligent cybersecurity with RAKSHAK AI. Detect threats, identify phishing attacks, scan suspicious files and URLs, and stay protected with AI-powered security intelligence.",

  applicationName: "RAKSHAK AI",

  keywords: [
    "RAKSHAK AI",
    "AI Cybersecurity",
    "Cyber Threat Detection",
    "Phishing Protection",
    "Malware Detection",
    "URL Scanner",
    "Cyber Threat Intelligence",
    "Online Security",
  ],

  category: "technology",

  robots: {
    index: true,
    follow: true,
  },

  openGraph: {
    type: "website",
    title: "RAKSHAK AI — Intelligent Cybersecurity Protection",
    description:
      "Your intelligent security companion for a safer digital world.",
    siteName: "RAKSHAK AI",
  },

  twitter: {
    card: "summary_large_image",
    title: "RAKSHAK AI — Intelligent Cybersecurity Protection",
    description:
      "AI-powered cyber threat detection and digital protection.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  themeColor: "#174edb",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <SessionPresence />
        {children}
      </body>
    </html>
  );
}

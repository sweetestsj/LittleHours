import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { PwaRegister } from "@/components/pwa-register";
import { withBasePath } from "@/lib/base-path";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-plus-jakarta-sans",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#FBF7F0",
};

export const metadata: Metadata = {
  title: "LittleHours — Screen-Free Toddler Ideas",
  description:
    "Instant, screen-free toddler activities tailored to age, weather, and location.",
  applicationName: "LittleHours",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "LittleHours",
  },
  icons: {
    icon: withBasePath("/icons/favicon-32.png"),
    apple: withBasePath("/icons/apple-touch-icon.png"),
  },
  formatDetection: {
    telephone: false,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} ${fraunces.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-linen text-ink font-sans flex flex-col">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}

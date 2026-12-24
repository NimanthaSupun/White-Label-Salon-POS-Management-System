import { ConnectionStatus } from "./connection-status";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  icons: { icon: "/favicon.ico", apple: "/app-icon/180" },
  manifest: "/manifest.webmanifest",
  title: "Salon POS",
  description:
    "The staff workspace for your salon’s point of sale and day-to-day management.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <ConnectionStatus />
        {children}
      </body>
    </html>
  );
}

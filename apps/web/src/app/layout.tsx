import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Salon POS",
  description: "Salon point of sale and management",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}

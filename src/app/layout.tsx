import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Campus Drops | Team TriMomo",
  description: "Explore sample campus meals by all-in price and shared pickup time.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className="antialiased">
      <body>{children}</body>
    </html>
  );
}

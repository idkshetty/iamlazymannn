import type { Metadata } from "next";
import "./disaster.css";

export const metadata: Metadata = {
  title: "i am too lazy to think of a name",
  description: "Your class. One chaotic gift exchange. Make a Secret Santa draw and reveal your person privately.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}

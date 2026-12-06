import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { assetPath } from "@/lib/assets";
import "./disaster.css";

export const metadata: Metadata = {
  title: "i am too lazy to think of a name",
  description:
    "Your class. One chaotic gift exchange. Spin the Secret Santa wheel and lock in your person.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  icons: {
    icon: assetPath("/favicon.svg"),
    shortcut: assetPath("/favicon.svg"),
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const bodyStyle = {
    "--santa-bg": `url("${assetPath("/santa-background.png")}")`,
  } as CSSProperties;

  return (
    <html lang="en">
      <body className="antialiased" style={bodyStyle}>
        {children}
      </body>
    </html>
  );
}

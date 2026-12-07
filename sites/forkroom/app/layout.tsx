import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "GH0ST Forkroom · Agent Studio",
  description:
    "Fork a GH0ST protocol agent, give it your own instructions, and compare its answers with the original in a blind test.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

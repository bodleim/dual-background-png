import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "배경이 바뀌면 사진도 바뀝니다",
  description:
    "투명 PNG 한 장에 사진 두 장을 넣습니다. 어두운 배경에서는 A가, 밝은 배경에서는 B가 보입니다. 전부 브라우저에서 처리됩니다.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}

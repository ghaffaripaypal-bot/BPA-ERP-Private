import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BPA ERP | سامانه یکپارچه کارخانه",
  description: "نسخه نمایشی مدیریت تولید، کیفیت، انبار و گزارش کارخانه BPA",
  icons: {
    icon: "/persian-arsa-logo.png",
    shortcut: "/persian-arsa-logo.png",
    apple: "/persian-arsa-logo.png",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}

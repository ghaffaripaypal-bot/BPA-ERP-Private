import type { Metadata } from "next";
import "./globals.css";
import "./release-theme.css";
import "./appearance.css";
import "./form-review.css";
import "./design-system.css";

export const metadata: Metadata = {
  title: "BPA ERP | سامانه یکپارچه کارخانه",
  description: "سامانه مدیریت تولید، کیفیت، انبار و گزارش کارخانه BPA",
  manifest: "/site.webmanifest",
  appleWebApp: { capable: true, title: "BPA ERP", statusBarStyle: "default" },
  icons: {
    icon: "/app-icon-192.png",
    shortcut: "/app-icon-192.png",
    apple: [{url:"/apple-touch-icon.png",sizes:"180x180",type:"image/png"}],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}

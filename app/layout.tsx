import type { Metadata } from "next";
import "./theme-tokens.css";
import "./globals.css";
import "./release-theme.css";
import "./appearance.css";
import "./form-review.css";
import "./design-system.css";

const browserFavicon = "/favicon-evotec-76fca67a.png";

export const metadata: Metadata = {
  title: "BPA ERP | سامانه یکپارچه کارخانه",
  description: "سامانه مدیریت تولید، کیفیت، انبار و گزارش کارخانه BPA",
  manifest: "/site.webmanifest",
  appleWebApp: { capable: true, title: "BPA ERP", statusBarStyle: "default" },
  icons: {
    icon: [{ url: browserFavicon, sizes: "256x256", type: "image/png" }],
    shortcut: browserFavicon,
    apple: [{url:"/apple-touch-icon.png",sizes:"180x180",type:"image/png"}],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl"><head><style>{`.session-loading{min-height:100vh;display:grid;place-content:center;gap:18px;text-align:center;margin:0;background:#eef0f3;color:#19283e;font-family:BPA-Vazir,sans-serif}.session-loading>img{width:72px;margin:auto}.startup-alert-placeholder{display:none}.startup-alert-placeholder.alert-skeleton{display:block;width:min(560px,85vw);padding:20px;text-align:right}.startup-alert-placeholder p{margin:0 0 16px}.startup-alert-placeholder i{display:block;height:18px;border-radius:8px;background:#d1d7e0;margin:12px 0}.startup-alert-placeholder i:last-child{height:88px}.session-loading:has(.startup-alert-placeholder.alert-skeleton)>b{display:none}`}</style></head><body>{children}<script dangerouslySetInnerHTML={{__html:`if(new URLSearchParams(location.search).get('view')==='system-alerts'){document.querySelector('[data-startup-alert]')?.classList.add('alert-skeleton')}`}}/></body></html>;
}

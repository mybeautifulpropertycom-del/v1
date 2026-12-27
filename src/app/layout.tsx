import { Suspense } from "react";
import { MetaPixelTracking } from "@/components/meta-pixel-tracking";
import type { Metadata } from "next";
import Script from "next/script";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/playfair-display";
import "./globals.css";
import "@/styles/atelier.css";
import "@/styles/footer.css";
import "@/styles/admin.css";
import "@/styles/publication-packages.css";
import "@/styles/property-print.css";
import "@/styles/neighbourhood.css";
import "@/styles/workspace-typography.css";
import "@/styles/agent-guide.css";
import "@/styles/white-label.css";
import "@/styles/property-appearance.css";
import "@/styles/property-pricing.css";
import { htmlLanguage } from "@/i18n/config";
import { GOOGLE_ADS_ID } from "@/lib/google-ads";
import { PLATFORM_DOMAIN } from "@/lib/platform-brand";
import { agencyInvitationFragment } from "@/lib/white-label";
import { HOME_TITLE, HOME_DESCRIPTION, siteOrigin } from "@/lib/seo";

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: {
    default: HOME_TITLE,
    template: "%s | Următoarea Proprietate",
  },
  description: HOME_DESCRIPTION,
  // Give search crawlers a stable URL for the platform favicon.
  icons: {
    icon: { url: "/icon.png", type: "image/png", sizes: "96x96" },
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={htmlLanguage}>
      <head>
        <Script id="platform-mouseflow" strategy="beforeInteractive">
          {`
            (() => {
              if (location.hostname !== ${JSON.stringify(PLATFORM_DOMAIN)} ||
                  /^\\/(confirma-email|resetare-parola)(?:\\/|$)/.test(location.pathname)) return;
              const fragment = new URLSearchParams(location.hash.slice(1));
              const query = new URLSearchParams(location.search);
              if (fragment.has('access_token') || fragment.has('token_hash') ||
                  fragment.has(${JSON.stringify(agencyInvitationFragment)}) ||
                  query.has('token_hash') || query.has('payment_intent_client_secret') ||
                  query.has('client_secret')) return;

              window._mfq = window._mfq || [];
              if (document.getElementById('platform-mouseflow-project')) return;
              const mf = document.createElement('script');
              mf.id = 'platform-mouseflow-project';
              mf.type = 'text/javascript';
              mf.defer = true;
              mf.src = 'https://cdn.mouseflow.com/projects/71d8bad1-7e6b-4823-9018-df4500dfbe35.js';
              document.head.appendChild(mf);
            })();
          `}
        </Script>
      </head>
      <body>
        {children}
        <Suspense fallback={null}>
          <MetaPixelTracking />
        </Suspense>
        <Script id="platform-google-tag" strategy="beforeInteractive">
          {`
            (() => {
              if (location.hostname !== ${JSON.stringify(PLATFORM_DOMAIN)} ||
                  /^\\/(confirma-email|resetare-parola)(?:\\/|$)/.test(location.pathname)) return;
              const fragment = new URLSearchParams(location.hash.slice(1));
              const query = new URLSearchParams(location.search);
              if (fragment.has('access_token') || fragment.has('token_hash') ||
                  fragment.has(${JSON.stringify(agencyInvitationFragment)}) ||
                  query.has('token_hash')) return;

              window.dataLayer = window.dataLayer || [];
              window.gtag = window.gtag || function () {
                window.dataLayer.push(arguments);
              };
              window.gtag('consent', 'default', {
                ad_storage: 'denied',
                ad_user_data: 'denied',
                ad_personalization: 'denied',
                analytics_storage: 'denied'
              });
              window.gtag('js', new Date());
              const adsId = ${JSON.stringify(GOOGLE_ADS_ID)};
              window.gtag('config', adsId);

              for (const src of [
                'https://www.googletagmanager.com/gtag/js?id=' + adsId,
                'https://www.googletagmanager.com/gtm.js?id=GTM-WVTF8PDW'
              ]) {
                const tag = document.createElement('script');
                tag.async = true;
                tag.src = src;
                document.head.appendChild(tag);
              }
            })();
          `}
        </Script>
      </body>
    </html>
  );
}

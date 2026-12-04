import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { SubscriptionProvider } from "@/hooks/useSubscription";
import { DevNoServiceWorker } from "./DevNoServiceWorker";
import { AethericConsciousnessProvider } from "@/components/consciousness/AethericConsciousnessProvider";
import { SystemHealthProvider } from "@/components/providers/SystemHealthProvider";
import { FeatureTooltipProvider } from "@/components/help/FeatureTooltip";
import FlagsDebug from "@/components/FlagsDebug";
import { CapacitorBoot } from "@/components/CapacitorBoot";
import { NativeSessionHydrator } from "@/components/NativeSessionHydrator";
import { MobileRouteGuard } from "@/components/mobile/MobileRouteGuard";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { BetaBanner } from "@/components/BetaBanner";
import BugReportButton from "@/components/bugs/BugReportButton";
import { MaiaPresence } from "@/components/maia/presence/MaiaPresence";
import { AuthenticatedListeningBoundary } from "@/components/listening/AuthenticatedListeningBoundary";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Soullab — We build for the soul",
  description: "Soullab explores what carries transformation forward. We build environments that help meaningful relationships, experiences, and practices continue shaping our lives over time.",
  manifest: "/manifest.json",
  metadataBase: process.env.MAIA_CABIN_MODE === "offline"
    ? new URL(process.env.MAIA_CABIN_ORIGIN || "http://127.0.0.1:43121")
    : new URL("https://soullab.life"),
  openGraph: {
    type: "website",
    locale: "en_US",
    url: process.env.MAIA_CABIN_MODE === "offline"
      ? (process.env.MAIA_CABIN_ORIGIN || "http://127.0.0.1:43121")
      : "https://soullab.life",
    siteName: "Soullab",
    title: "Soullab — We build for the soul",
    description: "Soullab explores what carries transformation forward. We build environments that help meaningful relationships, experiences, and practices continue shaping our lives over time. Through MAIA, practitioner worlds, and living communities, we seek to support relationships of care, wisdom, and service while returning people more fully to their own lives.",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "Soullab — We build for the soul",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Soullab — We build for the soul",
    description: "Soullab explores what carries transformation forward. We build environments that help meaningful relationships, experiences, and practices continue shaping our lives over time.",
    images: ["/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Soullab"
  },
  // Favicon assets live at the public/ root; only the PWA icon-NxN set and the
  // apple splash screens live under public/icons/. Paths here must match that
  // split — a /icons/favicon-*.png reference 404s on every page load.
  icons: {
    icon: [
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      // No 48x48 PNG exists; favicon.ico is a real 48x48 icon resource.
      { url: "/favicon.ico", sizes: "48x48", type: "image/x-icon" },
      { url: "/icons/icon-192x192.png", sizes: "192x192", type: "image/png" }
    ],
    apple: "/apple-touch-icon.png",
    shortcut: "/favicon-32x32.png"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Accessibility: never cap zoom. Members with low vision must be able to
  // magnify to at least 200% (WCAG 1.4.4). A 1.2 ceiling meant someone who
  // could not read the text could not enlarge it either.
  maximumScale: 5,
  minimumScale: 0.9,
  userScalable: true,
  viewportFit: "cover",
  // The soft keyboard must shrink the layout viewport, not float over it.
  // Default ("resizes-visual") leaves the layout viewport at full height, so a
  // `position: fixed` bottom composer stays pinned behind the keyboard — the
  // member taps, focus succeeds, and the field they were aiming at silently
  // disappears under the keys. "resizes-content" makes fixed bottom elements
  // ride above the keyboard instead.
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#1A1513" }
  ]
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* 🔍 DIAGNOSTIC: Global error listeners — catch crashes before React boundary */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){
            console.log('[LAYOUT:head] script executing url=' + location.pathname);
            window.addEventListener('error', function(e) {
              console.log('[LAYOUT:error] ' + e.message + ' @ ' + e.filename + ':' + e.lineno);
            });
            window.addEventListener('unhandledrejection', function(e) {
              console.log('[LAYOUT:rejection] ' + String(e.reason));
            });
          })();
        `}} />
        {/* 🔖 BUILD STAMP v6 + PWA Audio Unlock */}
        <script dangerouslySetInnerHTML={{ __html: `
          (function(){
            console.log('🔖 LAYOUT BUILD: v6-PWA-FIX');

            // Detect PWA mode
            var isPWA = window.matchMedia('(display-mode: standalone)').matches ||
                        window.navigator.standalone === true;
            console.log('📱 PWA mode:', isPWA);

            // 🔊 iOS/PWA AUDIO UNLOCK
            window.__maiaAudioUnlocked = false;
            window.__maiaGlobalAudio = null;
            window.__maiaAudioContext = null;

            function unlockAudio() {
              if (window.__maiaAudioUnlocked) return;
              // Session Room admits media only after runtime + transport admission.
              // Never touch audio there; keep listening so leaving the room still unlocks.
              if (/^\\/(open|studio)\\/session-room(\\/|$)/.test(window.location.pathname)) return;
              console.log('🔓 [GLOBAL] Attempting iOS/PWA audio unlock...');

              // METHOD 1: Create and play Audio element SYNCHRONOUSLY
              try {
                var audio = new Audio();
                audio.setAttribute('playsinline', '');
                audio.setAttribute('webkit-playsinline', '');
                audio.playsInline = true;
                audio.volume = 1.0;
                // Tiny silent MP3
                audio.src = 'data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4LjI5LjEwMAAAAAAAAAAAAAAA//tUAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAACAAADhAAzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMz//////////////////////////////////////////////////////////////////8AAAAATGF2YzU4LjUyAAAAAAAAAAAAAAAAJAAAAAAAAAAAA4SQg5C0AAAAAAD/+9DEAAPH1sVGABGuEvKorHAiNbAAAAA0LS0tLS0tLVVVVVVVVVVVVVVVVVVVVQAAAAAVFRUVFRUVFRUVFRUVFRUVFRUAAAAAAAAlJSUlJSUlJSUlJSUlJSUlJSUlJQAAAAAAIiIiIiIiIiIiIiIiIiIiIiIAAAAAAAAAAAAA';

                // CRITICAL: Call play() synchronously in gesture handler
                var playPromise = audio.play();

                // Store immediately (don't wait for promise)
                window.__maiaGlobalAudio = audio;

                if (playPromise) {
                  playPromise.then(function() {
                    audio.pause();
                    audio.currentTime = 0;
                    window.__maiaAudioUnlocked = true;
                    console.log('✅ [GLOBAL] Audio element unlocked!');
                  }).catch(function(e) {
                    console.warn('⚠️ [GLOBAL] Audio play failed:', e.name, e.message);
                  });
                }
              } catch(e) {
                console.warn('⚠️ [GLOBAL] Audio element error:', e);
              }

              // METHOD 2: Also unlock AudioContext (needed for some browsers)
              try {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (AC) {
                  var ctx = new AC();
                  window.__maiaAudioContext = ctx;
                  if (ctx.state === 'suspended') {
                    ctx.resume().then(function() {
                      console.log('✅ [GLOBAL] AudioContext resumed');
                    });
                  }
                  // Create silent oscillator to fully unlock
                  var osc = ctx.createOscillator();
                  var gain = ctx.createGain();
                  gain.gain.value = 0.001;
                  osc.connect(gain);
                  gain.connect(ctx.destination);
                  osc.start(0);
                  osc.stop(ctx.currentTime + 0.1);
                  console.log('✅ [GLOBAL] AudioContext unlocked');
                }
              } catch(e) {
                console.warn('⚠️ [GLOBAL] AudioContext error:', e);
              }

              // Remove listeners after first attempt
              document.removeEventListener('click', unlockAudio, true);
              document.removeEventListener('touchstart', unlockAudio, true);
              document.removeEventListener('touchend', unlockAudio, true);
            }

            // Listen for first interaction - touchend is most reliable for PWA
            document.addEventListener('click', unlockAudio, true);
            document.addEventListener('touchstart', unlockAudio, true);
            document.addEventListener('touchend', unlockAudio, true);

            console.log('🔓 [GLOBAL] Audio unlock listeners ready');
          })();
        `}} />
      </head>
      <body className={`${inter.className} bg-[#1A1513]`} suppressHydrationWarning>
        <BetaBanner />
        <CapacitorBoot />
        <NativeSessionHydrator />
        <FlagsDebug />
        <AppErrorBoundary>
        {/* Global "Report a bug" affordance — self-renders only for signed-in members */}
        <BugReportButton />
        <SubscriptionProvider>
          <DevNoServiceWorker />
          <SystemHealthProvider autoStart={true} emergencyThreshold={0.4}>
            <AethericConsciousnessProvider>
              <FeatureTooltipProvider>
                <MobileRouteGuard>
                  {/* Canonical MAIA relationship layer — mounted exactly once.
                      Renders a quiet handle + conversation sheet on governed
                      member rooms only; children pass through untouched
                      everywhere else. See components/maia/presence/MaiaPresence.tsx */}
                  <AuthenticatedListeningBoundary
                    enabled={process.env.SOULLAB_LISTEN_REVIEW_ENABLED === "1"}
                    runtimeMode={process.env.MAIA_CABIN_MODE === "offline" ? "offline" : "online"}
                  >
                    <MaiaPresence>
                      {children}
                    </MaiaPresence>
                  </AuthenticatedListeningBoundary>
                </MobileRouteGuard>
              </FeatureTooltipProvider>
            </AethericConsciousnessProvider>
          </SystemHealthProvider>
        </SubscriptionProvider>
        </AppErrorBoundary>
      </body>
    </html>
  );
}
const { execSync } = require('child_process');

// Build identity captured at BUILD TIME. next.config eval happens once, when
// `next build` / `next dev` starts — never per-request — so these are honest
// build-time values, not a runtime clock. Surfaced to the client as
// NEXT_PUBLIC_BUILD_* and read by BUILD_STAMP in lib/http/apiBase.ts.
// Truthful by construction: if git is unavailable the values read 'UNSTAMPED',
// never a fabricated SHA.
function gitOr(cmd, fallback) {
  try {
    return execSync(cmd, { stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim() || fallback;
  } catch {
    return fallback;
  }
}
const BUILD_SHA = gitOr('git rev-parse --short HEAD', 'UNSTAMPED');
const BUILD_BRANCH = gitOr('git rev-parse --abbrev-ref HEAD', 'UNSTAMPED');
// Full ISO timestamp of when this build / dev-server started (build time).
const BUILD_TIME = new Date().toISOString();
const BUILD_DATE = BUILD_TIME.slice(0, 10);
// Explicit build mode: the fast-lane launcher sets NEXT_PUBLIC_BUILD_MODE;
// otherwise derive from Capacitor flags, else 'web'.
const BUILD_MODE =
  process.env.NEXT_PUBLIC_BUILD_MODE ||
  process.env.CAPACITOR_MODE ||
  (process.env.CAPACITOR_BUILD ? 'capacitor' : 'web');
// Product version, read from package.json — the same source `npm version` bumps.
// It was previously unset, so BUILD_STAMP.version fell through to its hardcoded
// '1.1.0' fallback and the Settings footer reported v1.1 while the app shipped
// as 1.2.0. Derived, not restated: one authority, no second literal to drift.
const APP_VERSION = require('./package.json').version;

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Member surface ≠ admin/monitor surface. Next's dev indicator (the "N" pill
  // with issue/build-activity counts) is a diagnostic artifact and does not
  // belong in the ambient field, even during local dev. Diagnostics remain
  // available via devtools/console; they should never be ambient chrome.
  // See: docs/canon/MAIA_SOVEREIGNTY_INVARIANTS.md (observable on intent,
  // invisible by default).
  devIndicators: false,
  env: {
    NEXT_PUBLIC_BUILD_SHA: BUILD_SHA,
    NEXT_PUBLIC_BUILD_DATE: BUILD_DATE,
    NEXT_PUBLIC_BUILD_BRANCH: BUILD_BRANCH,
    NEXT_PUBLIC_BUILD_TIME: BUILD_TIME,
    NEXT_PUBLIC_BUILD_MODE: BUILD_MODE,
    NEXT_PUBLIC_VERSION: APP_VERSION,
  },
  typescript: {
    // Use core tsconfig for build - real ship entrypoints (app/**, components, hooks)
    // Excludes _backend, labtools, and tests
    tsconfigPath: 'tsconfig.core.json',
    // TODO: Enable strict checking after fixing pre-existing type errors
    ignoreBuildErrors: true,
  },
  // ESLint configuration moved to .eslintrc.json - no longer supported in Next.js 16
  // eslint config removed per Next.js 16 requirements
  images: {
    unoptimized: true,
  },
  // Allow mobile app to access dev server resources
  allowedDevOrigins: ['192.168.4.210:3005', '192.168.4.210', 'localhost'],
  // PWA Configuration
  trailingSlash: false,
  output: process.env.CAPACITOR_BUILD ? 'export' : 'standalone',
  distDir: process.env.CAPACITOR_BUILD ? 'out' : '.next',
  assetPrefix: process.env.CAPACITOR_BUILD ? '' : undefined,

  // Fix workspace root warning - set explicit output file tracing
  outputFileTracingRoot: __dirname,

  // Desktop Cabin is an external-distribution artifact, not a repository
  // snapshot. Dynamic fs paths can cause @vercel/nft to conservatively trace
  // unrelated repo material. Keep the web build unchanged; only the explicit
  // offline Cabin build excludes material that must never cross the package
  // boundary. Runtime-required files must be moved to an admitted runtime
  // location rather than widening this list.
  ...(process.env.MAIA_CABIN_MODE === 'offline' ? {
    outputFileTracingExcludes: {
      '/*': [
        './backups/**/*',
        './artifacts/**/*',
        './docs/**/*',
        './scripts/**/*',
        './database/**/*',
        './data/ain/source/**/*',
        './data/library-sources/**/*',
        './data/sacred-texts/**/*',
        './data/voice-training/**/*',
        './books/**/*',
        './Community-Commons/**/*',
        './tests/**/*',
        './**/__tests__/**/*',
        './android/**/*',
        './ios/**/*',
        './desktop-app/**/*',
        './jarvis-desktop/**/*',
        './beta-deployment/**/*',
        './community-pages-temp/**/*',
        './mcp-servers/**/*',
        './compact-companion/**/*',
        './chess-tools/**/*',
        './mobile/**/*',
        './maia-android-debug*.apk',
        './.git',
        './.git/**/*',
        './.env*',
        './**/.env*',
        './**/*.pem',
        './**/*.p8',
        './**/*.p12',
        './.next/cache/**/*',
        './.next/standalone/**/*',
      ],
    },
  } : {}),

  // Progressive Web App optimizations
  reactStrictMode: false,
  compress: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,

  // PWA Headers - only for web builds (not compatible with static export for Capacitor)
  ...(process.env.CAPACITOR_BUILD ? {} : {
    async headers() {
      return [
        {
          source: '/sw.js',
          headers: [
            {
              key: 'Cache-Control',
              value: 'no-cache, no-store, must-revalidate'
            }
          ]
        },
        {
          source: '/consciousness-sw.js',
          headers: [
            {
              key: 'Cache-Control',
              value: 'no-cache, no-store, must-revalidate'
            }
          ]
        },
        {
          source: '/manifest.json',
          headers: [
            {
              key: 'Content-Type',
              value: 'application/manifest+json'
            }
          ]
        }
      ];
    },
    // Legacy /maia/* world URLs — the rail was remapped to the canonical
    // homes of each world, but old bookmarks and external links should
    // still resolve. Permanent (308) so clients cache the new location.
    //
    // /now-what/pitch — the Now What? pitch deck (Larry Closs program), served
    // from public/now-what/index.html with a clean address. The pitch was
    // demoted OUT of the entry path (2026-07-08): /now-what now redirects
    // straight into the live room (see redirects() below) so a person here to
    // practice lands in the practice, not a slideshow. Prospects get the deck
    // at /now-what/pitch. Plain-array rewrites are afterFiles: if an app route
    // at app/now-what/pitch/page.tsx ever ships, it takes precedence and this
    // rewrite becomes inert — no collision.
    async rewrites() {
      return [
        {
          source: '/now-what/pitch',
          destination: '/now-what/index.html',
        },
      ];
    },
    // NOTE: redirects defined here run at the Next.js edge layer, BEFORE
    // any route prerendering. This is the only reliable way to emit a
    // true 308 for paths whose "page" would otherwise be collapsed into a
    // cached HTML response by the static optimizer. Do not try to express
    // these as page-level permanentRedirect() — the optimizer will cache
    // the HTML and the browser will receive 200 instead of 308.
    async redirects() {
      return [
        // Spelling aliases for the Now What? door — /whatnow and /what-now are
        // what a person types from memory (the founder did, 2026-07-10). They
        // land on the canonical entry, which then routes to the room. NOT
        // permanent: aliases follow the entry, they don't cache-pin it.
        {
          source: '/whatnow',
          destination: '/now-what',
          permanent: false,
        },
        {
          source: '/what-now',
          destination: '/now-what',
          permanent: false,
        },
        // /now-what/guide never existed as a page — the rail compass pointed
        // here from its introduction until 2026-07-16 (404, audit ruling R-B).
        // The rail now targets /now-what; this alias catches stale client
        // bundles still pushing the old path after deploy.
        {
          source: '/now-what/guide',
          destination: '/now-what',
          permanent: false,
        },
        // /now-what — HOME as entry (2026-08-03), replacing the room-as-entry
        // redirect added 2026-07-08.
        //
        // That redirect existed because `/now-what` had no page: the field had
        // rooms and no threshold, so the entry had to borrow one of the rooms.
        // Sending an arriving person straight into a session is the right
        // default only when there is nowhere else to arrive — it asks them to
        // start working before they have seen what is theirs, and it gives a
        // returning person no place that holds the thread of their own work.
        //
        // `app/now-what/page.tsx` is now that place, so the borrowed entry is
        // removed rather than repointed. The unauthenticated flow still
        // composes: /now-what → middleware auth gate → /now-what/arrive →
        // back to Home, signed in. The room stays one door away, from Home.
        //
        // NOT re-added as a permanent redirect anywhere: the aliases above
        // (/whatnow, /what-now, /now-what/guide) all target /now-what and now
        // land on Home, which is what each of them was reaching for.
        // /begin was deprecated 2026-05-16 in favor of /signin as the
        // canonical threshold/auth surface. Page-level redirect() did not
        // work here for the reasons noted above — the page was statically
        // optimized and served as 200 with the NEXT_REDIRECT digest
        // serialized into the body instead of a true 307/308.
        {
          source: '/begin',
          destination: '/signin',
          permanent: true,
        },
        {
          source: '/maia/patterns',
          destination: '/worlds/patterns',
          permanent: true,
        },
        {
          source: '/maia/journal',
          destination: '/labtools/journal',
          permanent: true,
        },
        {
          source: '/maia/wisdom',
          destination: '/wisdom-keepers/wisdom',
          permanent: true,
        },
        {
          source: '/community/library',
          destination: '/maia/community/library',
          permanent: true,
        },
        // Relational Field — moved out of the Jade Neural Command shell
        // (app/dashboard/*) into its own top-level route so it no longer
        // inherits a layout reserved for future Neural tech integration.
        // Also catches the short-lived /maia/relationships whisper shell.
        {
          source: '/dashboard/relationships',
          destination: '/relationships',
          permanent: true,
        },
        {
          source: '/dashboard/relationships/:id',
          destination: '/relationships/:id',
          permanent: true,
        },
        {
          source: '/maia/relationships',
          destination: '/relationships',
          permanent: true,
        },
      ];
    }
  }),

  // Handle external packages
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        crypto: false,
        stream: false,
        util: false,
        url: false,
        zlib: false,
        dns: false,
        // Add missing packages that should only run on server
        '@qdrant/js-client-rest': false,
        'better-sqlite3': false,
        'luxon': false,
        pg: false,
        'pg-native': false,
      };
    }

    // Enhanced fix for undici library bundling issue for Node.js v22+
    config.externals = config.externals || [];
    if (isServer) {
      // More comprehensive externalization of problematic libraries
      config.externals.push({
        'undici': 'commonjs undici',
        'formdata-polyfill/esm.min.js': 'commonjs formdata-polyfill/esm.min.js',
        'node:util': 'commonjs util',
        'node:crypto': 'commonjs crypto',
        'node:stream': 'commonjs stream',
        'node:url': 'commonjs url',
        'node:zlib': 'commonjs zlib',
        // pdf-parse v2 ships "type": "module" with a .cjs main entry, which
        // webpack's RSC interop layer can't reconcile (Object.defineProperty
        // on non-object error). Externalize so it loads via require() at
        // runtime instead of going through the bundler.
        'pdf-parse': 'commonjs pdf-parse',
      });

      // Additional externalization as function for problematic packages
      if (Array.isArray(config.externals)) {
        config.externals.push(({ context, request }, callback) => {
          // Externalize any undici-related imports
          if (/^undici/.test(request) || /node:/.test(request)) {
            return callback(null, `commonjs ${request}`);
          }
          callback();
        });
      }
    }

    // Ignore problematic modules during bundling
    config.ignoreWarnings = [
      ...(config.ignoreWarnings || []),
      /Failed to parse source map/,
      /Critical dependency: the request of a dependency is an expression/,
    ];

    // Handle undici in resolve.fallback instead of alias to avoid breaking Next.js internals
    if (!isServer) {
      config.resolve.fallback.undici = false;
    }

    // 🔥 CRITICAL COMPONENT OPTIMIZATION - SacredLabDrawer & PFI System
    // Ensure SacredLabDrawer and core components are prioritized during builds
    config.optimization = {
      ...config.optimization,
      splitChunks: {
        ...config.optimization.splitChunks,
        cacheGroups: {
          ...config.optimization.splitChunks.cacheGroups,
          // Critical core components - high priority
          'sacred-core': {
            name: 'sacred-core',
            chunks: 'all',
            test: /[\\/]components[\\/](SacredLabDrawer|LanguageSelector)\.tsx?$/,
            priority: 100,
            enforce: true,
          },
          // MAIA page - high priority
          'maia-core': {
            name: 'maia-core',
            chunks: 'all',
            test: /[\\/]app[\\/]maia[\\/]page\.tsx?$/,
            priority: 90,
            enforce: true,
          },
          // Sacred luxury retreat onboarding - protected from removal
          'sacred-onboarding': {
            name: 'sacred-onboarding',
            chunks: 'all',
            test: /[\\/]components[\\/]onboarding[\\/](CompleteWelcomeFlow|MAIADaimonIntroduction|DaimonWelcomeRitual|SacredSoulInduction)\.tsx?$/,
            priority: 85,
            enforce: true,
          },
          // PFI consciousness system
          'pfi-system': {
            name: 'pfi-system',
            chunks: 'all',
            test: /[\\/]lib[\\/]consciousness[\\/]field[\\/]/,
            priority: 80,
            enforce: true,
          },
        },
      },
    };

    // Add webpack alias for critical components to prevent import issues
    // Use Object.assign to avoid overwriting Next.js internal aliases
    Object.assign(config.resolve.alias, {
      '@/components/SacredLabDrawer': require('path').resolve(__dirname, 'components/SacredLabDrawer.tsx'),
      '@/types/core-components': require('path').resolve(__dirname, 'types/core-components.ts'),
    });

    return config;
  },

  // pdf-parse loads pdf.js and its worker file from disk at run time. The webpack build already externalizes it
  // (see webpack.externals above); Turbopack (next dev) bundled it, so pdf.js looked for pdf.worker.mjs inside .next
  // and every PDF failed to read on a dev preview. Keep both packages as plain Node requires under either bundler.
  serverExternalPackages: ['pdf-parse', 'pdfjs-dist'],

  // Turbopack configuration (Next.js 16 default bundler)
  turbopack: {
    // Empty config to silence the error - most webpack configs work fine in Turbopack
  },

  // Experimental features to ensure critical components load first
  experimental: {
    optimizeCss: true,
    // A packaged Cabin runtime lives inside a signed macOS app bundle. Next's
    // default ISR disk cache writes route-cache files under .next/server at
    // runtime, which mutates sealed resources after launch and invalidates the
    // Developer ID signature. Offline Cabin therefore keeps ISR cache
    // in-memory only; web/production behavior remains unchanged.
    isrFlushToDisk: process.env.MAIA_CABIN_MODE === 'offline' ? false : true,
    // Next 16 request-body buffer for requests traversing proxy.ts.
    proxyClientMaxBodySize: 30 * 1024 * 1024,
    // Ensure SacredLabDrawer is in the critical path
    largePageDataBytes: 128 * 1000, // 128KB
    serverActions: {
      bodySizeLimit: '500mb',
    },
  },
};

module.exports = nextConfig;
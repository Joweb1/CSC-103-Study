import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import fs from 'fs';
import path from 'path';
import { transform as lightningTransform } from 'lightningcss';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Unwraps top-level CSS `@layer <name> { ... }` blocks in their emitted order
 * and strips empty `@layer a, b;` declarations so older browsers (Chrome < 99,
 * Safari < 15.4, Firefox < 97, Opera < 85, Opera Mini) do not drop the entire
 * Tailwind CSS v4 stylesheet.
 */
function unwrapCssLayers(css: string): string {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    if (css.startsWith('@layer', i)) {
      const nextChar = css[i + 6];
      if (nextChar === ' ' || nextChar === '\t' || nextChar === '\n' || nextChar === '\r' || nextChar === '{') {
        let j = i + 6;
        while (j < len && css[j] !== '{' && css[j] !== ';') {
          j++;
        }
        if (j < len && css[j] === ';') {
          // Drop bare `@layer theme, base, components, utilities;` statement
          i = j + 1;
          continue;
        }
        if (j < len && css[j] === '{') {
          // Find matching closing brace for this @layer block
          let depth = 1;
          let k = j + 1;
          let inString: string | null = null;
          while (k < len && depth > 0) {
            const ch = css[k];
            if (inString) {
              if (ch === '\\') {
                k += 2;
                continue;
              }
              if (ch === inString) inString = null;
            } else if (ch === '"' || ch === "'") {
              inString = ch;
            } else if (ch === '/' && css[k + 1] === '*') {
              const endComment = css.indexOf('*/', k + 2);
              k = endComment === -1 ? len : endComment + 2;
              continue;
            } else if (ch === '{') {
              depth++;
            } else if (ch === '}') {
              depth--;
              if (depth === 0) break;
            }
            k++;
          }
          if (depth === 0) {
            const inner = css.slice(j + 1, k);
            out += unwrapCssLayers(inner);
            i = k + 1;
            continue;
          }
        }
      }
    }
    out += css[i];
    i++;
  }
  return out;
}

/**
 * Downlevels emitted production CSS for broad browser compatibility:
 * - Converts oklch()/oklab() colors to standard sRGB
 * - Converts modern media query ranges (width >= 40rem) to (min-width: 40rem)
 * - Flattens CSS nesting & expands logical shorthand like `inset`
 * - Unwraps `@layer` blocks in exact cascade order for Chrome < 99 / Safari < 15.4 / Opera Mini
 */
function crossBrowserCssCompatPlugin(): Plugin {
  return {
    name: 'cross-browser-css-compat',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (!fileName.endsWith('.css') || asset.type !== 'asset') continue;
        const rawCss = typeof asset.source === 'string' ? asset.source : Buffer.from(asset.source).toString('utf8');
        try {
          const transformed = lightningTransform({
            filename: fileName,
            code: Buffer.from(rawCss, 'utf8'),
            minify: true,
            targets: {
              chrome: 58 << 16,
              safari: 11 << 16,
              ios_saf: 11 << 16,
              firefox: 58 << 16,
              edge: 79 << 16,
              opera: 45 << 16,
            },
          });
          asset.source = unwrapCssLayers(Buffer.from(transformed.code).toString('utf8'));
        } catch (err) {
          console.warn(`CSS compatibility downlevel skipped for ${fileName}:`, err);
        }
      }
    },
  };
}

export default defineConfig(() => {
  const rootDir = import.meta.dirname ?? process.cwd();
  return {
    plugins: [
      react(),
      tailwindcss(),
      legacy({
        targets: [
          'chrome >= 41',
          'safari >= 9',
          'ios >= 9',
          'firefox >= 52',
          'edge >= 79',
          'opera >= 30',
          'android >= 5',
        ],
        modernTargets: 'edge>=79, firefox>=67, chrome>=64, safari>=12, chromeAndroid>=64, iOS>=12',
        modernPolyfills: true,
        renderLegacyChunks: true,
      }),
      crossBrowserCssCompatPlugin(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: null,
        manifest: {
          id: '/',
          name: 'CSC 103 Study',
          short_name: 'CSC 103',
          description: 'Physical turn-based multiplayer flashcard game, CBT practice, and offline study hub for CSC 103.',
          theme_color: '#0e0e13',
          background_color: '#0e0e13',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/*-legacy-*.js', '**/polyfills-legacy-*.js'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/healthz$/],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      allowedHosts: true as const,
      // HMR is disabled in AI Studio when DISABLE_HMR=true.
      hmr: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      ws: process.env.DISABLE_HMR === 'true' ? (false as const) : undefined,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

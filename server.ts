import { execFile } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import dotenv from 'dotenv';
import { sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import { createApiRouter } from './src/server/routes.ts';
import { realTimeHub } from './src/server/gameHub.ts';
import { ensureSeeded } from './src/server/seed.ts';

dotenv.config();

const execFileAsync = promisify(execFile);

const STATIC_ASSET_EXT_RE = /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|woff2?|ttf|eot|json|webmanifest|txt|xml)$/i;

// Prevent unhandled async errors or socket errors from crashing the server and resetting active client connections
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection (recovered):', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught server exception:', err);
});

async function ensureSchemaAndSeed() {
  const check = await db.execute(sql`SELECT to_regclass('public.courses') AS tbl`);
  const firstRow = (check as unknown as { rows?: Array<{ tbl?: string | null }> })?.rows?.[0];
  if (!firstRow?.tbl) {
    console.log('Database tables not found — running drizzle-kit push automatically...');
    const bin = path.resolve(
      process.cwd(),
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'drizzle-kit.cmd' : 'drizzle-kit'
    );
    const { stdout, stderr } = await execFileAsync(bin, [
      'push',
      '--config=src/db/drizzle.config.ts',
      '--force',
    ]);
    if (stdout) console.log(stdout.trim());
    if (stderr) console.error(stderr.trim());
  }
  await ensureSeeded();
  console.log('CSC 103 official curriculum database is ready.');
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Safe cross-browser security & popup-compatibility headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    // Required so Firebase Google Sign-In popups do not fail on modern Chromium/Safari
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });

  // Lightweight health endpoint for Render / load balancers (never blocked by DB seeding)
  app.get('/healthz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, uptimeSeconds: Math.round(process.uptime()) });
  });

  app.use(express.json({ limit: '4mb' }));

  app.use('/api', createApiRouter());

  // Return JSON 404 for unknown /api/* paths instead of falling through to index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const server = http.createServer(app);

  // Align Node HTTP timeouts with Render / Cloudflare reverse proxies to prevent ERR_CONNECTION_RESET & 502s
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  server.requestTimeout = 120_000;

  server.on('clientError', (err, socket) => {
    if ((err as NodeJS.ErrnoException)?.code === 'ECONNRESET' || !socket.writable) {
      return;
    }
    try {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    } catch {
      // ignore
    }
  });

  realTimeHub.attach(server);

  if (process.env['NODE_ENV'] !== 'production') {
    // Unregister any previously installed dev service worker so stale /@vite/client scripts are never served
    app.get('/dev-sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        'self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",(e)=>{e.waitUntil(self.registration.unregister().then(()=>self.clients.matchAll()).then((clients)=>clients.forEach((c)=>c.navigate(c.url))))});'
      );
    });

    // Prevent browsers or proxies from caching /@vite/client across dev server restarts
    app.use('/@vite/client', (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      next();
    });

    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env['DISABLE_HMR'] === 'true';
    const isHttpsProxy = Boolean(process.env['APP_URL']?.startsWith('https://'));
    const vite = await createViteServer({
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('/vite/dist/client/client.mjs')) {
                  return code
                    .replace(
                      /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                      'const transport = normalizeModuleRunnerTransport({ async connect() {}, async disconnect() {}, send() {} });'
                    )
                    .replace(
                      'reject(/* @__PURE__ */ new Error("WebSocket closed without opened."));',
                      'resolve();'
                    );
                }
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: hmrDisabled ? false : { server, clientPort: isHttpsProxy ? 443 : undefined },
        hmr: hmrDisabled ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');

    // Long-term immutable caching for content-hashed Vite bundles; no-cache for SW, manifest, and HTML shell
    app.use(
      express.static(distDir, {
        etag: true,
        lastModified: true,
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );

    // Never return index.html for missing JS/CSS/icon assets (prevents MIME-type blank screens after deploys)
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/icons/') ||
        STATIC_ASSET_EXT_RE.test(req.path)
      ) {
        res.status(404).type('text/plain').send('Not Found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Final Express error handler so malformed JSON / upload errors return clean JSON instead of dropping sockets
  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 500;
    const message = err instanceof Error ? err.message : 'Internal server error.';
    console.error('Express route error:', err);
    res.status(status).json({ error: message });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CSC 103 Study server running on http://0.0.0.0:${PORT}`);
    ensureSchemaAndSeed().catch((err) => {
      console.error('Automatic database schema push / seed failed (check DATABASE_URL):', err);
    });
  });

  // Graceful shutdown for zero-downtime Render deploys
  const shutdown = (signal: string) => {
    console.log(`Received ${signal} — draining active connections...`);
    realTimeHub.shutdown();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});

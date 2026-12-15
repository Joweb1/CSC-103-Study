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

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  app.use('/api', createApiRouter());

  const server = http.createServer(app);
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
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`CSC 103 Study server running on http://0.0.0.0:${PORT}`);
    ensureSchemaAndSeed().catch((err) => {
      console.error('Automatic database schema push / seed failed (check DATABASE_URL):', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Server boot failed:', err);
  process.exit(1);
});

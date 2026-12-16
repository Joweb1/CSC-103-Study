import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { ensureSeeded } from './seed.ts';

const execFileAsync = promisify(execFile);

let readyPromise: Promise<void> | null = null;
let readyCompleted = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function initSchemaAndSeedOnce(): Promise<void> {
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
  readyCompleted = true;
  console.log('CSC 103 official curriculum database is ready.');
}

/**
 * Serializes schema verification + curriculum seeding across startup and incoming API requests
 * with automatic retry for Render PostgreSQL cold wakeups.
 */
export function ensureDatabaseReady(): Promise<void> {
  if (readyCompleted) return Promise.resolve();
  if (readyPromise) return readyPromise;

  readyPromise = (async () => {
    const maxAttempts = 3;
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        await initSchemaAndSeedOnce();
        return;
      } catch (err) {
        lastError = err;
        console.error(
          `Database readiness attempt ${attempt}/${maxAttempts} failed:`,
          err instanceof Error ? err.message : err
        );
        if (attempt < maxAttempts) {
          await sleep(1500 * attempt);
        }
      }
    }
    throw lastError;
  })().catch((err) => {
    readyPromise = null;
    throw err;
  });

  return readyPromise;
}

export function isDatabaseReady(): boolean {
  return readyCompleted;
}

export async function pingDatabase(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const started = Date.now();
  try {
    await db.execute(sql`SELECT 1 AS ok`);
    return { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Database connection failed',
    };
  }
}

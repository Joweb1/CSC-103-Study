import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const databaseUrl = process.env['DATABASE_URL']?.trim();
    const explicitDisableSsl =
      process.env['SQL_SSL'] === 'false' ||
      Boolean(databaseUrl && /sslmode=disable/i.test(databaseUrl));
    const useSsl =
      !explicitDisableSsl &&
      (process.env['SQL_SSL'] === 'true' ||
        Boolean(databaseUrl && /sslmode=(?:require|verify-ca|verify-full|prefer|no-verify)|render\.com|neon\.tech|supabase\.co/i.test(databaseUrl)));

    const sharedOptions = {
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      max: Number(process.env['PG_POOL_MAX'] || 12),
      // Recycle idle connections quickly so Render/cloud NAT firewalls never hand out dead sockets
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 20_000,
      statement_timeout: 25_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
      allowExitOnIdle: false,
    };

    global._postgresPool = new Pool(
      databaseUrl
        ? {
            connectionString: databaseUrl,
            ...sharedOptions,
          }
        : {
            host: process.env['SQL_HOST'],
            port: process.env['SQL_PORT'] ? Number(process.env['SQL_PORT']) : undefined,
            user: process.env['SQL_USER'],
            password: process.env['SQL_PASSWORD'],
            database: process.env['SQL_DB_NAME'],
            ...sharedOptions,
          }
    );

    global._postgresPool.on('error', (err) => {
      console.error('Idle PostgreSQL pool client reset (pool will reconnect automatically):', err.message);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

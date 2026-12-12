import dotenv from 'dotenv';
import path from 'path';
import { Pool, type PoolClient } from 'pg';

dotenv.config({ path: path.join(__dirname, '../.env') });

export type DbProvider = 'supabase' | 'neon' | 'aiven' | 'local';

const databaseUrlRaw = process.env.DATABASE_URL;

if (!databaseUrlRaw) {
  console.error('DATABASE_URL is missing from server/.env');
}

// Strip sslmode and channel_binding so node-postgres ssl config works uniformly across providers
const databaseUrl =
  databaseUrlRaw
    ?.replace(/([?&])(sslmode|channel_binding)=[^&]*&?/g, '$1')
    .replace(/[?&]$/, '') || '';

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing from server/.env');
}

export function detectDbProvider(url: string): DbProvider {
  const lower = url.toLowerCase();
  if (lower.includes('supabase.com') || lower.includes('supabase.co')) return 'supabase';
  if (lower.includes('neon.tech')) return 'neon';
  if (lower.includes('aivencloud.com')) return 'aiven';
  return 'local';
}

export const dbProvider: DbProvider = detectDbProvider(databaseUrl);

const PROVIDER_DEFAULTS: Record<
  DbProvider,
  { max: number; idleTimeoutMillis: number; connectionTimeoutMillis: number; keepAliveInitialDelayMillis: number }
> = {
  supabase: { max: 12, idleTimeoutMillis: 30000, connectionTimeoutMillis: 15000, keepAliveInitialDelayMillis: 10000 },
  neon: { max: 10, idleTimeoutMillis: 15000, connectionTimeoutMillis: 30000, keepAliveInitialDelayMillis: 10000 },
  aiven: { max: 7, idleTimeoutMillis: 20000, connectionTimeoutMillis: 15000, keepAliveInitialDelayMillis: 5000 },
  local: { max: 15, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, keepAliveInitialDelayMillis: 10000 },
};

const defaults = PROVIDER_DEFAULTS[dbProvider];
const poolMax = Number(process.env.DB_POOL_MAX) || defaults.max;
const poolIdle = Number(process.env.DB_IDLE_TIMEOUT) || defaults.idleTimeoutMillis;
const isLocalDb = dbProvider === 'local' && (databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1'));

export const dbConnectionConfig = {
  connectionString: databaseUrl,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
};

console.log(`[DB] Provider: ${dbProvider} (pool max=${poolMax}, idle=${poolIdle}ms)`);
if (dbProvider === 'supabase' && databaseUrl.includes(':6543')) {
  console.warn('[DB] Warning: Supabase port 6543 (Transaction Pooler) detected; Session Pooler (port 5432) is recommended for advisory locks and session timeouts.');
}

export const db = new Pool({
  ...dbConnectionConfig,
  max: poolMax,
  idleTimeoutMillis: poolIdle,
  connectionTimeoutMillis: defaults.connectionTimeoutMillis,
  keepAlive: true,
  keepAliveInitialDelayMillis: defaults.keepAliveInitialDelayMillis,
});

// Catch idle client errors so they don't crash the Node.js process
// The pg Pool will automatically remove and replace the faulty client on the next query
db.on('error', (err, _client) => {
  console.error('Unexpected error on idle database client', err);
});

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The original error is more useful than a rollback failure.
    }
    throw err;
  } finally {
    client.release();
  }
}

// Centralized Supabase client configuration
import { createClient } from '@supabase/supabase-js';
import type { Database } from '../../types/supabase';
import { logger } from '@/services/LoggingService';
import { createDatabaseError, type DatabaseError } from './databaseError';
import { createStepUpFetch } from '@/features/step-up/stepUpFetch';
import { requestStepUp } from '@/features/step-up/stepUpStore';
import { createReadDeadlineFetch } from './readDeadlineFetch';
import { withRequestScheduler } from './requestScheduler';
import { deviceClockAuthStorage, withTokenArrivalTracking } from './deviceClockSession';

// Environment variables with fallbacks
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Validate environment variables
if (!supabaseUrl) {
  throw new Error('Missing environment variable: VITE_SUPABASE_URL');
}

if (!supabaseAnonKey) {
  throw new Error('Missing environment variable: VITE_SUPABASE_ANON_KEY');
}

// Create typed Supabase client. Its fetch answers a step-up refusal (MYK9-1208): a refund
// or role change the server refused for want of a recent sign-in prompts once and replays.
export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: true,
    // MYK9-3635: a token just issued is not "expired" because the device clock is wrong.
    storage: deviceClockAuthStorage(),
  },
  db: {
    schema: 'public',
    // MYK9-1421: transient read retries run inside createReadDeadlineFetch under one budget.
    retry: false,
  },
  global: {
    headers: {
      'X-Client-Info': 'myK9Show@1.0.0',
    },
    fetch: withTokenArrivalTracking(
      createStepUpFetch(requestStepUp, withRequestScheduler(createReadDeadlineFetch()))
    ),
  },
});

/** Creates a request client whose authorization cannot change with the shared auth session. */
export const createSessionBoundSupabaseClient = (accessToken: string) =>
  createClient<Database>(supabaseUrl, supabaseAnonKey, {
    accessToken: async () => accessToken,
    // Retries run once, inside createReadDeadlineFetch's budget, as on the main client.
    db: { schema: 'public', retry: false },
    global: {
      headers: { 'X-Client-Info': 'myK9Show@1.0.0' },
      fetch: withRequestScheduler(createReadDeadlineFetch()),
    },
  });

/**
 * A client that never carries the signed-in session: every request goes out as
 * `anon`. For reads that are public by intent and must return the PUBLIC
 * answer even when staff are signed in on the device — the venue TV display
 * (MYK9-969: a secretary signed in on the TV must not unmask private results).
 * `accessToken` returning null makes supabase-js send the anon key as the
 * bearer and keeps this client off the shared auth session entirely.
 */
export const publicSupabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  accessToken: async () => null,
  db: { schema: 'public', retry: false },
  global: {
    headers: { 'X-Client-Info': 'myK9Show@1.0.0' },
    fetch: withRequestScheduler(createReadDeadlineFetch()),
  },
});

// Database query logging utility (development only)
export const logQuery = (table: string, operation: string, duration: number, error?: string) => {
  if (import.meta.env.DEV) {
    // Development logging (unused in production)
    const logData = {
      timestamp: new Date().toISOString(),
      table,
      operation,
      duration: `${duration}ms`,
      status: error ? 'ERROR' : 'SUCCESS',
      ...(error && { error }),
    };

    logger.debug(
      `🗄️ DB Query [${operation.toUpperCase()}]: ${table} (${duration}ms) ${error ? `❌ ${error}` : '✅'}`,
      'database',
      logData
    );
  }
};

// Type-safe error handling. Defined in a client-free module so tests can import
// the real implementation without constructing a Supabase client (MYK9-177);
// re-exported here because every call site imports it from this module.
export { createDatabaseError };
export type { DatabaseError };

export const signOut = async () => {
  const { error } = await supabase.auth.signOut();
  return { error };
};

// Connection pool status (informational)
export const getConnectionInfo = () => ({
  url: supabaseUrl,
  hasValidConfig: !!(supabaseUrl && supabaseAnonKey),
  environment: import.meta.env.MODE || 'development',
});

export default supabase;

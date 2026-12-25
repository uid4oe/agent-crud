import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

interface DbClientOptions {
  poolSize?: number;
  ssl?: boolean;
}

export function createDbClient(connectionString: string, options: DbClientOptions = {}) {
  const client = postgres(connectionString, {
    max: options.poolSize,
    ssl: options.ssl ? "require" : undefined,
  });
  const db = drizzle(client, { schema });

  return Object.assign(db, {
    close: async () => {
      await client.end();
    },
  });
}

export type DbClient = ReturnType<typeof createDbClient>;

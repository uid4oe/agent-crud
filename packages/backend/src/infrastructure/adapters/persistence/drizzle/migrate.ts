import { resolve } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { loadEnv, parseEnvBoolean } from "../../../config/config.js";
import { isMainModule } from "../../../config/is-main-module.js";

export const MIGRATIONS_FOLDER = resolve(import.meta.dirname, "../../../../../drizzle");

const runMigrations = async () => {
  loadEnv();
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    console.error("DATABASE_URL environment variable is required");
    process.exit(1);
  }

  console.log("Running migrations...");

  const sslEnabled = parseEnvBoolean(process.env.DB_SSL, false) === true;
  const sql = postgres(connectionString, {
    max: 1,
    ssl: sslEnabled ? "require" : undefined,
  });

  try {
    const db = drizzle(sql);
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    console.log("Migrations completed successfully");
  } finally {
    await sql.end();
  }
};

if (isMainModule(import.meta.url)) {
  runMigrations().catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
}

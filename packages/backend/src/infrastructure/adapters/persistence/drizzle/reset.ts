import postgres from "postgres";
import { loadEnv, parseEnvBoolean } from "../../../config/config.js";

const resetDatabase = async () => {
  loadEnv();
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    console.error("DATABASE_URL environment variable is required");
    process.exit(1);
  }

  console.log("Resetting database schema (dropping public schema)...");

  const sslEnabled = parseEnvBoolean(process.env.DB_SSL, false) === true;
  const sql = postgres(connectionString, {
    max: 1,
    ssl: sslEnabled ? "require" : undefined,
  });

  try {
    await sql`DROP SCHEMA IF EXISTS public CASCADE`;
    await sql`CREATE SCHEMA public`;
    await sql`GRANT ALL ON SCHEMA public TO CURRENT_USER`;
    await sql`GRANT ALL ON SCHEMA public TO public`;
    console.log("Database reset completed successfully.");
  } catch (err) {
    console.error("Failed to reset database:", err);
    process.exit(1);
  } finally {
    await sql.end();
  }
};

resetDatabase();

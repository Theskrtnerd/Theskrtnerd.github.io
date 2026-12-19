import { readFileSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import env from "@next/env";

env.loadEnvConfig(process.cwd());
try {
  const sql = neon(process.env.DATABASE_URL || process.env.POSTGRES_URL);
  const schema = readFileSync(new URL("./practice-schema.sql", import.meta.url), "utf8");
  const statements = schema.trim().split(/;\s*\n/).filter(Boolean);
  await sql.transaction(statements.map(statement => sql.query(statement)));
  const [row] = await sql`SELECT count(*) FROM practice_tracks`;
  console.log(`Practice schema ready. ${row.count} tracks.`);
} catch {
  console.error("Practice schema failed. Check the database connection and permissions.");
  process.exitCode = 1;
}

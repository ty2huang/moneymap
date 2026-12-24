import { fileURLToPath } from "node:url";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// Updates the tables of the database at DATABASE_URL. Drizzle's own command doesn't say why it failed, or that it
// skipped a migration.

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));

const url = new URL(process.env.DATABASE_URL || "missing:");
if (!url.protocol.startsWith("postgres")) {
  throw new Error("DATABASE_URL has to be set to an address that starts with postgres://");
}
// Neon's addresses have it, but the client sends it on as a setting, which the server refuses.
url.searchParams.delete("channel_binding");
// "require" alone would accept anyone's certificate.
if (url.searchParams.get("sslmode") === "require") url.searchParams.set("sslmode", "verify-full");

const sql = postgres(url.href, { max: 1, onnotice: () => {} });

async function updateTables() {
  await migrate(drizzle(sql), { migrationsFolder });

  // It only looks at the date of the last one applied, so it skips an older one that was merged later.
  const rows = await sql<{ hash: string }[]>`SELECT hash FROM drizzle.__drizzle_migrations`;
  const applied = new Set(rows.map(({ hash }) => hash));
  const missing = readMigrationFiles({ migrationsFolder }).filter(({ hash }) => !applied.has(hash));
  if (missing.length > 0) {
    const dates = missing.map(({ folderMillis }) => folderMillis).join(", ");
    throw new Error(
      `The database doesn't have the migrations dated ${dates} in migrations/meta/_journal.json. ` +
        "They were changed after they were applied, or are older than one that was applied before them.",
    );
  }
}

// GitHub's logs are public, and errors of the connection name the database's host.
function withoutAddress(error: unknown) {
  const cause = error instanceof Error && error.cause ? error.cause : error;
  if (cause instanceof postgres.PostgresError) return `${cause.message} (${cause.code})`;
  if (cause instanceof Error && "code" in cause) return `Can't connect: ${cause.code}`;
  return cause instanceof Error ? cause.message : String(cause);
}

try {
  await updateTables();
  console.log("The tables are up to date");
} catch (error) {
  console.error(withoutAddress(error));
  process.exitCode = 1;
} finally {
  await sql.end();
}

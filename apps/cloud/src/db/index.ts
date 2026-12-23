import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

// Needed for each request, because Workers can't use a connection that another request opened. Hyperdrive keeps the real
// connections open in between, and closes this one when the request ends:
// https://developers.cloudflare.com/hyperdrive/concepts/connection-lifecycle/
export function openDatabase(env: Env): Database {
  // Looking up the types of arrays takes an extra query, and no table has an array.
  const client = postgres(env.HYPERDRIVE.connectionString, { max: 5, fetch_types: false });
  return drizzle(client, { schema });
}

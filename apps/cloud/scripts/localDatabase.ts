import { type AddressInfo, createServer, type Socket } from "node:net";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

interface Options {
  // Kept in memory without it.
  dir?: string;
  // 0 picks a free one.
  port: number;
  migrations?: string;
}

const OWN_MIGRATIONS = fileURLToPath(new URL("../migrations", import.meta.url));

const SSL_REQUEST = 80877103;
const READY = "Z".charCodeAt(0);
const TERMINATE = "X".charCodeAt(0);
const IDLE = "I".charCodeAt(0);
const SYNC = new Uint8Array(["S".charCodeAt(0), 0, 0, 0, 4]);

// PostgreSQL inside this process, so that nobody has to install it.
//
// PGlite has one session, so connections take turns: a turn lasts until the server says it's idle, which is after a
// transaction ends. @electric-sql/pglite-socket switches after each message instead, which mixes up the queries of two
// connections: https://github.com/electric-sql/pglite/tree/main/packages/pglite-socket
export async function startLocalDatabase({ dir, port, migrations = OWN_MIGRATIONS }: Options) {
  const postgres = await PGlite.create(dir);
  await migrate(drizzle(postgres), { migrationsFolder: migrations });

  let lastTurn = Promise.resolve();
  function takeTurn(): Promise<() => void> {
    const before = lastTurn;
    const { promise, resolve } = Promise.withResolvers<void>();
    lastTurn = promise;
    return before.then(() => resolve);
  }

  async function serve(socket: Socket) {
    let endTurn: (() => void) | null = null;
    try {
      for await (const message of messagesFrom(socket)) {
        if (message[0] === TERMINATE) break;
        endTurn ??= await takeTurn();
        const answer = await postgres.execProtocolRaw(message);
        socket.write(answer);
        // An answer ends with ReadyForQuery (a type, a length of 4 bytes and a status) if it has one.
        if (answer.at(-6) === READY && answer.at(-1) === IDLE) {
          endTurn();
          endTurn = null;
        }
      }
    } finally {
      if (endTurn) {
        // After an error, everything else is ignored until this.
        await postgres.execProtocolRaw(SYNC);
        await postgres.exec("ROLLBACK");
        endTurn();
      }
      socket.end();
    }
  }

  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    socket.setNoDelay(true);
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    serve(socket).catch(() => socket.destroy());
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const { port: actualPort } = server.address() as AddressInfo;

  return {
    url: `postgres://postgres:postgres@127.0.0.1:${actualPort}/postgres`,
    async stop() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
      await postgres.close();
    },
  };
}

// https://www.postgresql.org/docs/current/protocol-message-formats.html
async function* messagesFrom(socket: Socket): AsyncGenerator<Uint8Array> {
  let buffered = Buffer.alloc(0);
  let isStarted = false;
  for await (const chunk of socket) {
    buffered = Buffer.concat([buffered, chunk as Buffer]);
    for (;;) {
      // Only the messages before the first query have no type in front of their length.
      const start = isStarted ? 1 : 0;
      if (buffered.length < start + 4) break;
      const end = start + buffered.readUInt32BE(start);
      if (buffered.length < end) break;
      const message = buffered.subarray(0, end);
      buffered = buffered.subarray(end);
      if (!isStarted && message.length === 8 && message.readUInt32BE(4) === SSL_REQUEST) {
        socket.write("N");
        continue;
      }
      isStarted = true;
      yield message;
    }
  }
}

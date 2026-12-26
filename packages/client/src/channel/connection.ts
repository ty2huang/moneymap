import { type Channel, startHandshake } from "./channel";

const HANDSHAKE_MS = 15_000;

export interface Connection {
  send(message: Uint8Array): void;
  close(): void;
}

interface Handlers {
  // With Channel.binding. Null without encryption.
  onOpen(binding: Uint8Array | null): void;
  onMessage(message: Uint8Array): void;
  // Not called after close().
  onClose(): void;
}

interface Options extends Handlers {
  url: string;
  // Null connects without encryption, which is only for a home server in local mode.
  serverKey: Uint8Array | null;
  openSocket?: ((url: string) => WebSocket) | undefined;
}

export function connect({ url, serverKey, openSocket, ...handlers }: Options): Connection {
  const socket = openSocket ? openSocket(url) : new WebSocket(url);
  socket.binaryType = "arraybuffer";
  const handshake = serverKey && startHandshake(serverKey);
  let channel: Channel | null = null;
  let isClosed = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;

  function close() {
    isClosed = true;
    clearTimeout(timeout);
    socket.close();
  }
  function fail() {
    if (isClosed) return;
    close();
    handlers.onClose();
  }

  socket.onopen = () => {
    if (isClosed) return;
    if (!handshake) {
      handlers.onOpen(null);
      return;
    }
    socket.send(new Uint8Array(handshake.first));
    timeout = setTimeout(fail, HANDSHAKE_MS);
  };
  socket.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
    if (isClosed) return;
    const received = new Uint8Array(data);
    let message = received;
    if (handshake) {
      try {
        if (!channel) {
          channel = handshake.finish(received);
          clearTimeout(timeout);
          handlers.onOpen(channel.binding);
          return;
        }
        message = new Uint8Array(channel.open(received));
      } catch (error) {
        console.error("Couldn't decrypt what the home server sent", error);
        fail();
        return;
      }
    }
    handlers.onMessage(message);
  };
  socket.onclose = fail;

  return {
    send(message) {
      const sent = channel ? channel.seal(message) : message;
      socket.send(new Uint8Array(sent));
    },
    close,
  };
}

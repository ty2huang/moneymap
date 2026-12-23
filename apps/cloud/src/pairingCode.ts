import { DurableObject } from "cloudflare:workers";

// Without letters and digits that look alike.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LENGTH = 6;

export function newPairingCode(): string {
  // 32 characters divide 256 evenly, so each is as likely as the others.
  const bytes = crypto.getRandomValues(new Uint8Array(LENGTH));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export function readPairingCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "");
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

interface Claim {
  serverId: string;
  expiresAt: number;
}

// One object per code, named by the code, so two servers can't show the same one.
export class PairingCode extends DurableObject<Env> {
  async claim(serverId: string, expiresAt: number): Promise<boolean> {
    if (this.serverId()) return false;
    this.ctx.storage.kv.put<Claim>("claim", { serverId, expiresAt });
    await this.ctx.storage.setAlarm(expiresAt);
    return true;
  }

  serverId(): string | null {
    const claim = this.ctx.storage.kv.get<Claim>("claim");
    return claim && claim.expiresAt > Date.now() ? claim.serverId : null;
  }

  // Only the first to ask gets it.
  async take(): Promise<string | null> {
    const serverId = this.serverId();
    await this.ctx.storage.deleteAll();
    return serverId;
  }

  override async alarm() {
    await this.ctx.storage.deleteAll();
  }
}

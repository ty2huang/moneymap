import { DurableObject } from "cloudflare:workers";
import { newCode, readCode } from "./codes";

const LENGTH = 6;

export const newPairingCode = () => newCode(LENGTH);
export const readPairingCode = (typed: string) => readCode(typed, LENGTH);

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

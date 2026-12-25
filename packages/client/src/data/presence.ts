import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { type Presence, PresenceSchema, type PresenceUpdate } from "@moneymap/contract/home";
import { createStore } from "zustand/vanilla";
import { readPage, writePage } from "./codec";
import type { Page } from "./model";

const SEND_EVERY_MS = 150;

// What someone has selected on their page.
export interface RecordSpot {
  // Empty for nothing.
  recordId: string;
  // The key of a sheet's column. Empty for the whole record.
  column: string;
}
const NOTHING: RecordSpot = { recordId: "", column: "" };

export interface Viewer extends RecordSpot {
  // One for each open app, so the same person can have several.
  sessionId: string;
  userId: string;
  page: Page;
}

export interface PresenceState {
  // Where this person is.
  page: Page | null;
  // The other open apps, on every page.
  viewers: readonly Viewer[];
}

type Send = (presence: Presence) => void;

export class Whereabouts {
  readonly #store = createStore<PresenceState>(() => ({ page: null, viewers: [] }));
  readonly store = this.#store;
  readonly #isInFront: () => boolean;
  #spot = NOTHING;
  // Null without a connection.
  #send: Send | null = null;
  #sent = "";
  #wait: ReturnType<typeof setTimeout> | undefined;

  constructor(isInFront: () => boolean) {
    this.#isInFront = isInFront;
  }

  goTo(page: Page | null) {
    if (page === this.#store.getState().page) return;
    this.#store.setState({ page });
    this.#spot = NOTHING;
    this.update();
  }

  // Left out if it's about a page that this person has left by now.
  select(page: Page, spot: RecordSpot | null) {
    if (page !== this.#store.getState().page) return;
    this.#spot = spot ?? NOTHING;
    this.update();
  }

  connected(send: Send) {
    this.#send = send;
    this.update();
  }

  disconnected() {
    this.#send = null;
    this.#sent = "";
    clearTimeout(this.#wait);
    this.#wait = undefined;
    if (this.#store.getState().viewers.length) this.#store.setState({ viewers: [] });
  }

  receive({ sessionId, userId, presence }: PresenceUpdate) {
    const others = this.#store.getState().viewers.filter((v) => v.sessionId !== sessionId);
    const page = presence && readPage(presence.page);
    const viewer = page && {
      sessionId,
      userId,
      page,
      recordId: presence.recordId,
      column: presence.field,
    };
    this.#store.setState({ viewers: viewer ? [...others, viewer] : others });
  }

  // Tells the others, unless they know. Needed when the app comes to the front or goes to the back.
  update() {
    if (!this.#send || this.#wait) return;
    const place = this.#place();
    const key = JSON.stringify(place);
    if (key === this.#sent) return;
    this.#sent = key;
    this.#send(create(PresenceSchema, place));
    this.#wait = setTimeout(() => {
      this.#wait = undefined;
      this.update();
    }, SEND_EVERY_MS);
  }

  #place(): MessageInitShape<typeof PresenceSchema> {
    const { page } = this.#store.getState();
    if (!page || !this.#isInFront()) return {};
    return { page: writePage(page), recordId: this.#spot.recordId, field: this.#spot.column };
  }
}

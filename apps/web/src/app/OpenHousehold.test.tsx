import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import released from "../../VERSION?raw";
import { OpenHousehold } from "./OpenHousehold";
import { newQueryClient } from "./queries";

// A home server without records, which doesn't answer anything else.
class EmptyServer {
  static protocol = 1000;
  static appVersions: string[] = [];
  static pagesShown: pb.Page[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: ArrayBuffer }) => void) | null = null;
  constructor() {
    queueMicrotask(() => this.onopen?.());
  }
  send(bytes: Uint8Array) {
    const { requestId, message } = fromBinary(pb.ClientMessageSchema, bytes);
    const { protocol } = EmptyServer;
    if (message.case === "hello") {
      EmptyServer.appVersions.push(message.value.appVersion);
      this.#answer(requestId, {
        case: "welcome",
        value: create(pb.WelcomeSchema, { role: pb.Role.OWNER, epoch: "one", protocol }),
      });
    } else if (message.case === "load") {
      const value = create(pb.LoadPageSchema, { replacesAll: true, done: true });
      this.#answer(requestId, { case: "loadPage", value });
    } else if (message.case === "presence") {
      EmptyServer.pagesShown.push(message.value.page);
    }
  }
  close() {}
  #answer(requestId: number, message: pb.ServerMessage["message"]) {
    const bytes = toBinary(
      pb.ServerMessageSchema,
      create(pb.ServerMessageSchema, { requestId, message }),
    );
    queueMicrotask(() => this.onmessage?.({ data: new Uint8Array(bytes).buffer }));
  }
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", EmptyServer);
  vi.stubGlobal("scrollTo", () => {});
  Element.prototype.scrollTo = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  EmptyServer.protocol = 1000;
  EmptyServer.appVersions = [];
  EmptyServer.pagesShown = [];
});

const jordan = { userId: "u_1", name: "Jordan Lee", role: "owner" as const, hasLeft: false };

function open() {
  const queries = newQueryClient();
  const show = (isTooOld: boolean, serverUpdate?: string) => (
    <QueryClientProvider client={queries}>
      <OpenHousehold
        me={jordan}
        people={[jordan]}
        name="Lee"
        server={{ label: "Office PC", isOnline: true, isTooOld }}
        getAccess={() => ({ url: "ws://home.example/ws", token: "t", serverKey: null })}
        serverUpdate={serverUpdate}
        userMenu={() => ({ detail: "", label: "Account", header: "", entries: [] })}
      />
    </QueryClientProvider>
  );
  return { show, ...render(show(false)) };
}

test("records that are open stay open while the server updates", async () => {
  const { show, rerender } = open();
  await screen.findByRole("complementary", { name: "Main navigation" });
  const page = screen.getByRole("main").firstElementChild;
  rerender(show(false, "Updating"));
  expect(screen.getByRole("main").firstElementChild).toBe(page);
  expect(screen.queryByText("Updating")).toBeNull();
});

test("a server that was too old is tried again once it’s updated", async () => {
  EmptyServer.protocol = 1;
  const { show, rerender } = open();
  rerender(show(true, "Needs an update"));
  expect(await screen.findByText("Needs an update")).toBeDefined();
  expect(EmptyServer.pagesShown).toEqual([]);
  EmptyServer.protocol = 1000;
  rerender(show(false));
  expect(screen.getByText("Connecting to your home server…")).toBeDefined();
  expect(await screen.findByRole("complementary", { name: "Main navigation" })).toBeDefined();
  expect(screen.queryByText("Needs an update")).toBeNull();
  await waitFor(() => expect(EmptyServer.pagesShown).toEqual([pb.Page.OVERVIEW]));
});

test("the server is told the web app’s released version", async () => {
  open();
  await screen.findByRole("complementary", { name: "Main navigation" });
  expect(EmptyServer.appVersions).toEqual([released.trim()]);
  expect(EmptyServer.appVersions[0]).toMatch(/^\d+\.\d+\.\d+$/);
});

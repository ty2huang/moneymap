import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { accessTo } from "./api";
import { CloudApp } from "./CloudApp";

type Answer = (request: Record<string, unknown>) => unknown;

const refusal = (status: number, code: string) => Response.json({ code }, { status });
const signedOut = () => refusal(401, "unauthenticated");

function stubCloud(answers: Record<string, Answer>) {
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input), "http://test").pathname;
    const answer = answers[path.split("/").slice(-1)[0] ?? ""];
    if (!answer) throw new Error(`No answer for ${path}`);
    const { body } = init ?? {};
    const text = ArrayBuffer.isView(body) ? new TextDecoder().decode(body) : String(body ?? "{}");
    const answered = answer(JSON.parse(text));
    return answered instanceof Response ? answered : Response.json(answered);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

const renderApp = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CloudApp />
    </QueryClientProvider>,
  );

const user = { id: "u_1", name: "Jordan Lee", email: "jordan@example.com" };

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

test("asks people who aren’t signed in to sign in with Google", async () => {
  stubCloud({ GetMe: signedOut });
  renderApp();
  expect(await screen.findByRole("button", { name: "Continue with Google" })).toBeDefined();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("says so when Google sends someone back without signing them in", async () => {
  window.history.replaceState(null, "", "/?error=access_denied");
  stubCloud({ GetMe: signedOut });
  renderApp();
  expect((await screen.findByRole("alert")).textContent).toContain("You weren’t signed in");
});

test.each([
  ["creates a household on the computer that shows the code", false],
  ["opens a household whose creation failed at the last step", true],
])("%s", async (_, fails) => {
  const households: object[] = [];
  const created = vi.fn((request: Record<string, unknown>) => {
    households.push({ id: "h_1", name: request.name, currency: "CAD", myRole: "ROLE_OWNER" });
    return fails ? refusal(500, "internal") : { household: households[0] };
  });
  stubCloud({
    GetMe: () => ({ user, households }),
    CheckPairingCode: () => ({ computerName: "DEN-PC" }),
    CreateHousehold: created,
    GetHousehold: () => ({ members: [{ user, role: "ROLE_OWNER" }] }),
    CreateAccessToken: () => ({ accessToken: "token" }),
  });
  renderApp();

  fireEvent.click(await screen.findByRole("button", { name: "Create household" }));
  expect(screen.getByText("Give your household a name.")).toBeDefined();
  expect(created).not.toHaveBeenCalled();

  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  type("Household name", "The Lee Household");
  type("Pairing code", "abc-234");
  const computer = screen.getByLabelText("Name for that computer") as HTMLInputElement;
  await waitFor(() => expect(computer.value).toBe("DEN-PC"));
  fireEvent.click(screen.getByRole("button", { name: "Create household" }));

  expect(await screen.findByText("Connecting to your home server…")).toBeDefined();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeDefined();
  expect(created.mock.calls[0]?.[0]).toMatchObject({
    name: "The Lee Household",
    currency: "CAD",
    pairingCode: "ABC234",
    serverLabel: "DEN-PC",
  });
});

test("says when no computer shows the code", async () => {
  stubCloud({
    GetMe: () => ({ user }),
    CheckPairingCode: () => refusal(404, "not_found"),
  });
  renderApp();
  fireEvent.change(await screen.findByLabelText("Pairing code"), { target: { value: "ABC234" } });
  expect(await screen.findByText(/No computer shows this code/)).toBeDefined();
});

test("access is asked for again when it’s old, or to look for an offline home server", async () => {
  vi.useFakeTimers();
  let url = "";
  const fetch = stubCloud({ CreateAccessToken: () => ({ accessToken: "token", url }) });
  const getAccess = accessTo("h_1");
  const retryFor = async (ms: number) => {
    const before = fetch.mock.calls.length;
    for (let waited = 0; waited < ms; waited += 1000) {
      vi.advanceTimersByTime(1000);
      await expect(getAccess()).rejects.toThrow("no address");
    }
    return fetch.mock.calls.length - before;
  };
  await expect(getAccess()).rejects.toThrow("no address");
  expect(fetch).toHaveBeenCalledOnce();
  expect(await retryFor(60_000)).toBe(10);
  await retryFor(4 * 60_000);
  expect(await retryFor(10 * 60_000)).toBeLessThan(11);

  url = "wss://home.example/ws";
  vi.advanceTimersByTime(65_000);
  const asked = fetch.mock.calls.length;
  expect(await getAccess()).toEqual({ url, token: "token" });
  await getAccess();
  expect(fetch).toHaveBeenCalledTimes(asked + 1);
});

test("asks to sign in again if the session ends while the app opens", async () => {
  let isSignedIn = true;
  stubCloud({
    GetMe: () => {
      if (!isSignedIn) return signedOut();
      isSignedIn = false;
      return { user, households: [{ id: "h_1", name: "The Lee Household" }] };
    },
    GetHousehold: signedOut,
  });
  renderApp();
  expect(await screen.findByRole("button", { name: /Google/ })).toBeDefined();
});

test("someone who lost access or was signed out isn’t kept waiting", async () => {
  stubCloud({ CreateAccessToken: () => refusal(404, "not_found") });
  await expect(accessTo("h_1")()).rejects.toMatchObject({ refusal: "no-access" });
  stubCloud({ CreateAccessToken: signedOut });
  await expect(accessTo("h_1")()).rejects.toMatchObject({ refusal: "signed-out" });
});

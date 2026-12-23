import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0";
const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile";

function renderIn(userAgent: string, writeText = async (_text: string) => {}) {
  vi.stubGlobal("navigator", { userAgent, clipboard: { writeText } });
  render(
    <>
      <DownloadPage />
      <Toasts />
    </>,
  );
}

const mainDownload = () =>
  within(screen.getByRole("banner"))
    .queryByRole("link", { name: /^Download/ })
    ?.getAttribute("href");

const copyLinuxCommand = () =>
  fireEvent.click(screen.getByRole("button", { name: "Copy the command for Linux" }));

test.each([
  ["the setup program on Windows", WINDOWS, /\/latest\/download\/MoneyMap-Server-Setup\.exe$/],
  ["the package on Linux", LINUX, /\/latest\/download\/moneymap-server-linux-amd64\.deb$/],
])("offers %s first", (_, userAgent, file) => {
  renderIn(userAgent);
  expect(mainDownload()).toMatch(file);
});

test("sends people on a phone to a computer", () => {
  renderIn(PHONE);
  expect(mainDownload()).toBeUndefined();
  screen.getByText("Open this page on a Windows or Linux computer.");
});

test("copies the whole install command", async () => {
  const writeText = vi.fn(async () => {});
  renderIn(LINUX, writeText);
  copyLinuxCommand();
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(
    "curl -fsSL https://github.com/ty2huang/moneymap/releases/latest/download/install.sh | sh",
  );
});

test("says so when the browser refuses to copy", async () => {
  renderIn(LINUX, () => Promise.reject(new Error("refused")));
  copyLinuxCommand();
  await screen.findByText(/couldn’t be copied/);
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWithClipboard(writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(
    <>
      <DownloadPage />
      <Toasts />
    </>,
  );
  const [windows] = screen.getAllByRole("button", { name: "Copy the command" });
  if (!windows) throw new Error("There's no command to copy");
  fireEvent.click(windows);
}

test("copies the whole install command", async () => {
  const writeText = vi.fn(async () => {});
  renderWithClipboard(writeText);
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(
    "irm https://github.com/ty2huang/moneymap/releases/latest/download/install.ps1 | iex",
  );
});

test("says so when the browser refuses to copy", async () => {
  renderWithClipboard(() => Promise.reject(new Error("refused")));
  await screen.findByText(/couldn’t be copied/);
});

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { useIsPageInUse } from "./inUse";

afterEach(cleanup);

function Page() {
  const isInUse = useIsPageInUse();
  return (
    <>
      <p>{isInUse ? "In use" : "Free"}</p>
      <button type="button">Elsewhere</button>
      <input aria-label="Search" />
      {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: like the sheet's own table. */}
      <table role="grid" tabIndex={0} aria-label="Transactions" />
    </>
  );
}

test("a page is in use while a field has the focus", async () => {
  render(<Page />);
  screen.getByRole("textbox").focus();
  await screen.findByText("In use");
  screen.getByRole("button").focus();
  await screen.findByText("Free");
});

test.each(["keyDown", "pointerDown"] as const)(
  "a sheet with the focus only counts from the first %s in it",
  async (use) => {
    const { rerender } = render(<Page />);
    const sheet = screen.getByRole("grid");
    sheet.focus();
    rerender(<Page />);
    expect(screen.getByText("Free")).toBeDefined();
    fireEvent[use](sheet);
    await screen.findByText("In use");

    // Such as for a dialog, after which it's still what the person was doing.
    screen.getByRole("button").focus();
    await screen.findByText("Free");
    sheet.focus();
    await screen.findByText("In use");
  },
);

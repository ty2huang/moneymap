import { expect } from "@playwright/test";
import { signIn, test } from "./stack.ts";

test("the landing and download pages lead into the app, and older addresses still work", async ({
  context,
  page,
  stack,
}) => {
  const top = page.getByRole("banner");
  await page.goto("/");
  await expect(top.getByRole("link", { name: "Log in" })).toBeVisible();
  const wide = page.viewportSize();
  if (!wide) throw new Error("the page has no size");
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(top.getByRole("link", { name: "Start free" })).toBeInViewport({ ratio: 1 });
    // It stays above the page, which leaves 84 pixels for it where a link leads to.
    expect(await top.evaluate((bar) => bar.clientHeight)).toBeLessThan(84);
  }
  await page.setViewportSize(wide);
  await top.getByRole("link", { name: "Start free" }).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();

  // "/#downloads" is where they were for a while.
  for (const address of ["/download", "/download/", "/#downloads"]) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/download\/$/);
    await expect(page.getByRole("heading", { name: "MoneyMap Server Desktop" })).toBeVisible();
  }
  await top.getByRole("link", { name: "MoneyMap" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  await page.goto("/#records");
  await expect(page.getByRole("heading", { name: /^Your records stay/ })).toBeInViewport();
  await expect(top).toBeInViewport({ ratio: 1 });
  await page.goto("/#downloads");
  await expect(page).toHaveURL(/\/download\/$/);

  await signIn(stack, context, "Robin Shah");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByRole("button", { name: "Create a household" })).toBeVisible();
  await page.goto("/");
  await top.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("button", { name: "Create a household" })).toBeVisible();
  for (const address of ["/net-worth", "/net-worth/"]) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/app\/net-worth$/);
    await expect(page.getByRole("button", { name: "Create a household" })).toBeVisible();
  }
});

import { expect } from "@playwright/test";
import { signIn, test } from "./stack.ts";

test("the landing page leads into the app, and older addresses still work", async ({
  context,
  page,
  stack,
}) => {
  const top = page.getByRole("banner");
  await page.goto("/");
  await expect(top.getByRole("link", { name: "Log in" })).toBeVisible();
  await top.getByRole("link", { name: "Start free" }).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();

  for (const address of ["/download", "/download/"]) {
    await page.goto(address);
    await expect(page.getByRole("link", { name: "Download for Windows" })).toBeInViewport();
  }

  await signIn(stack, context, "Robin Shah");
  await page.goto("/");
  await top.getByRole("link", { name: "Dashboard" }).click();
  await expect(page.getByRole("button", { name: "Create a household" })).toBeVisible();
  for (const address of ["/net-worth", "/net-worth/"]) {
    await page.goto(address);
    await expect(page).toHaveURL(/\/app\/net-worth$/);
    await expect(page.getByRole("button", { name: "Create a household" })).toBeVisible();
  }
});

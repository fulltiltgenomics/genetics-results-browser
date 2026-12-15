import { test, expect } from "@playwright/test";
import { snapshot } from "./helpers/screenshot";

// smoke test: load the app shell and capture a screenshot. asserts only on
// elements that render WITHOUT backend data (sidebar + chat disclaimer), so it
// passes deterministically even when the API/BFF are down on the VM.
test("app shell renders and screenshots", async ({ page }) => {
  await page.goto("/");

  // the sidebar's toggle and menu are there independent of data/auth
  await expect(page.getByRole("button", { name: "Collapse sidebar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Help and data" })).toBeVisible();

  // the FinnGenie disclaimer caption renders under the input on the landing (chat) page at
  // desktop widths
  await expect(page.getByText(/FinnGenie is an AI tool/i)).toBeVisible();

  const file = await snapshot(page, "smoke-home");
  expect(file).toContain("smoke-home");
});

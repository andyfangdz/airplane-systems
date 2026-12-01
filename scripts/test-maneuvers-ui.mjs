import { test, expect } from "@playwright/test";

test("explore both pylons, the wings-level crossover, and the wind comparison", async ({ page }) => {
  await page.goto("/maneuvers/eights-on-pylons");
  const phase = page.getByRole("group", { name: "Jump to phase" });
  const progress = page.getByRole("slider", { name: "Maneuver progress" });
  await expect(page.locator("canvas")).toBeVisible();
  await phase.getByRole("button", { name: "Pylon A" }).click();
  await expect(phase.getByRole("button", { name: "Pylon A" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".maneuver-data dd").first()).toHaveText("85 kt");
  await phase.getByRole("button", { name: "Crossover" }).click();
  await expect(page.getByText(/Roll wings level and cross diagonally/)).toBeVisible();
  await phase.getByRole("button", { name: "Pylon B" }).click();
  await expect(page.getByText(/The left wing is low/)).toBeVisible();
  await page.getByRole("button", { name: "Calm", exact: true }).click();
  await expect(page.locator(".maneuver-data dd")).toHaveText(["100 kt", "885 ft"]);

  await page.getByRole("button", { name: "Overhead" }).click();
  await expect(page.getByRole("button", { name: "Overhead" })).toHaveAttribute("aria-pressed", "true");
  await progress.focus();
  await progress.press("End");
  await expect(phase.getByRole("button", { name: "Exit" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /Replay/ }).click();
  await expect(page.getByRole("button", { name: /Pause/ })).toBeVisible();
  await expect.poll(async () => Number(await progress.inputValue())).toBeGreaterThan(0);
  await page.getByRole("button", { name: /Pause/ }).click();
  await expect(page.getByRole("button", { name: /^Play/ })).toBeVisible();

  await page.getByRole("button", { name: /^Choose a model/ }).click();
  await expect(page.getByRole("group", { name: "Maneuvers" }).getByRole("button", { pressed: true })).toBeFocused();
});

import { expect, test } from "@playwright/test";

test("two rotating blades exchange thrust as they cross the disk", async ({ page }) => {
  await page.addInitScript(() => {
    const devtools = new EventTarget();
    devtools.addEventListener("observe", ({ detail: renderer }) => {
      if (!renderer?.isWebGLRenderer) return;
      const render = renderer.render.bind(renderer);
      renderer.render = (scene, camera) => {
        window.pFactorScene = scene;
        return render(scene, camera);
      };
    });
    window.__THREE_DEVTOOLS__ = devtools;
  });
  await page.goto("/components/p-factor");
  const arrows = () =>
    page.evaluate(
      () =>
        window.pFactorScene?.getObjectsByProperty("name", "Blade thrust").map((g) => (g.visible ? g.scale.x : 0)) ?? [],
    );
  await expect.poll(arrows).toHaveLength(2);
  expect(await page.evaluate(() => window.pFactorScene.getObjectsByProperty("name", "Propeller blade").length)).toBe(2);
  const difference = async () => {
    const [first, second] = await arrows();
    return first - second;
  };
  await expect.poll(difference).toBeGreaterThan(0);
  await expect(page.getByText("Nose yaws left", { exact: true })).toBeVisible();
  const rotation = page.getByRole("button", { name: "Slow rotation" });
  await rotation.click();
  await expect.poll(difference).toBeLessThan(0);
  await rotation.click();
  await page.getByRole("button", { name: "Aligned", exact: true }).click();
  await expect.poll(difference).toBe(0);
  await expect(page.getByText("No P-factor yaw", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Nose low", exact: true }).click();
  await expect(page.getByText("Nose yaws right", { exact: true })).toBeVisible();
  await page.getByRole("slider", { name: /Thrust level/ }).fill("0");
  await expect.poll(arrows).toEqual([0, 0]);
  await expect(page.getByText("No P-factor yaw", { exact: true })).toBeVisible();
});

test("side views compare both blade angles and retain flow settings when returning to the disk", async ({ page }) => {
  await page.goto("/components/p-factor");
  const view = page.getByRole("button", { name: "Blade side views" });
  await view.click();
  const rising = page.getByLabel("Rising blade angle of attack", { exact: true });
  const descending = page.getByLabel("Descending blade angle of attack", { exact: true });
  await expect(rising).toHaveText("α 2.7°");
  await expect(descending).toHaveText("α 3.8°");
  await page.getByRole("button", { name: "Aligned", exact: true }).click();
  await expect(rising).toHaveText("α 3.0°");
  await expect(descending).toHaveText("α 3.0°");
  await page.getByRole("button", { name: "Nose low", exact: true }).click();
  await expect(rising).toHaveText("α 3.8°");
  await expect(descending).toHaveText("α 2.7°");
  await view.click();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByText("Nose yaws right", { exact: true })).toBeVisible();
  await expect(view).toHaveAttribute("aria-pressed", "false");
});

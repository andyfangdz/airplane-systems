import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const devtools = new EventTarget();
    devtools.addEventListener("observe", ({ detail: renderer }) => {
      if (!renderer?.isWebGLRenderer) return;
      const render = renderer.render.bind(renderer);
      renderer.render = (scene, camera) => {
        window.pFactorScene = scene;
        window.pFactorCamera = camera;
        return render(scene, camera);
      };
    });
    window.__THREE_DEVTOOLS__ = devtools;
  });
  await page.goto("/components/p-factor");
});

test("two rotating blades exchange thrust as they cross the disk", async ({ page }) => {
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

test("both side cameras show wind, attack angle and loading at each installed blade", async ({ page }) => {
  const view = page.getByRole("combobox", { name: "Propeller view" });
  const rising = page.getByRole("group", { name: "Rising blade", exact: true });
  const descending = page.getByRole("group", { name: "Descending blade", exact: true });
  for (const side of ["rising", "descending"]) {
    await view.selectOption(side);
    await expect
      .poll(() => page.evaluate(() => Math.sign(window.pFactorCamera?.position.z)))
      .toBe(side === "rising" ? -1 : 1);
    await expect(rising.getByLabel("Angle of attack")).toHaveText("α 2.7°");
    await expect(descending.getByLabel("Angle of attack")).toHaveText("α 3.8°");
    await expect(rising.getByLabel("Blade loading")).toHaveText("29% thrust");
    await expect(descending.getByLabel("Blade loading")).toHaveText("71% thrust");
    const probes = await page.evaluate(() =>
      window.pFactorScene
        .getObjectsByProperty("name", "Blade measurement station")
        .map(
          (station) =>
            ["Blade chord", "Blade relative wind", "Blade angle of attack", "Blade thrust"].every(
              (name) => !!station.getObjectByName(name),
            ) && !!station.parent.getObjectByName("Propeller blade"),
        ),
    );
    expect(probes).toEqual([true, true]);
  }
  const drawnAngles = () =>
    page.evaluate(() =>
      window.pFactorScene.getObjectsByProperty("name", "Blade measurement station").map((station) => {
        const chord = station.getObjectByName("Blade chord").parent.rotation.y;
        const wind = station.getObjectByName("Blade relative wind").rotation.y;
        return ((chord - wind) * 180) / Math.PI;
      }),
    );
  const magnify = page.getByRole("checkbox", { name: "Magnify angles 3×" });
  await expect(magnify).toBeChecked();
  const enlarged = await drawnAngles();
  await magnify.uncheck();
  await expect.poll(async () => (await drawnAngles())[0]).toBeCloseTo(enlarged[0] / 3, 4);
  expect((await drawnAngles())[1]).toBeCloseTo(enlarged[1] / 3, 4);
  await expect(descending.getByLabel("Angle of attack")).toHaveText("α 3.8°");
  await expect(descending.getByLabel("Blade loading")).toHaveText("71% thrust");
  await magnify.check();
  await expect.poll(drawnAngles).toEqual(enlarged);
  await page.getByRole("button", { name: "Aligned", exact: true }).click();
  for (const blade of [rising, descending]) {
    await expect(blade.getByLabel("Angle of attack")).toHaveText("α 3.0°");
    await expect(blade.getByLabel("Blade loading")).toHaveText("50% thrust");
  }
  await page.getByRole("button", { name: "Nose low", exact: true }).click();
  await expect(rising.getByLabel("Angle of attack")).toHaveText("α 3.8°");
  await expect(rising.getByLabel("Blade loading")).toHaveText("71% thrust");
  await expect(descending.getByLabel("Blade loading")).toHaveText("29% thrust");
  await page.getByRole("slider", { name: /Thrust level/ }).fill("0");
  await expect(rising.getByLabel("Blade loading")).toHaveText("0 thrust");
  await expect(descending.getByLabel("Blade loading")).toHaveText("0 thrust");
  await view.selectOption("pilot");
  await expect(page.getByRole("button", { name: "Slow rotation" })).toBeVisible();
  await expect(rising.getByLabel("Angle of attack")).toHaveText("α 3.8°");
});

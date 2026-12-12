// Visual review only. Web projection, animation time and shading differ from Metal.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { chromium } from "@playwright/test";

const [attachments, server, output = ".shots/ios-comparison"] = process.argv.slice(2);
assert(attachments && server, "Pass the exported XCTest attachments directory and web origin (or --reuse)");
const web = join(output, "web");
await mkdir(web, { recursive: true });
const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const models = await json(resolve(import.meta.dirname, "../Library/library.json"));
const manifest = (await json(join(attachments, "manifest.json"))).flatMap((test) => test.attachments);
const views = models.flatMap((model) => model.systems.map((system) => model.id + "-" + system.id));
const native = new Map(
  views.map((name) => {
    const entry = manifest.find((a) => a.suggestedHumanReadableName.startsWith(name + "_"));
    assert(entry, "Missing Metal attachment for " + name);
    return [name, join(attachments, entry.exportedFileName)];
  }),
);

async function capture(browser, { id, category, systems }) {
  const page = await browser.newPage({ viewport: { width: 1190, height: 742 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      localStorage.setItem("tourDone", "1");
      localStorage.setItem("sr20theme", "light");
    });
    await page.route("**/_vercel/**", (route) => route.fulfill({ status: 204, body: "" }));
    const prefixes = { Components: "components", Engines: "engines", "Flight data": "fdr", Maneuvers: "maneuvers" };
    const path = category === "Airplanes" ? id + "/overview" : prefixes[category] + "/" + id;
    const response = await page.goto(new URL(path, server).href, { waitUntil: "domcontentloaded", timeout: 60000 });
    assert(response.ok(), path);
    await page.waitForSelector("canvas", { timeout: 60000 });
    await page.waitForFunction(
      () => !document.querySelector("[data-building]") || document.querySelector(".loader-skip"),
      null,
      { timeout: 90000 },
    );
    const skip = page.locator(".loader-skip").first();
    if (await skip.isVisible())
      await skip.click({ timeout: 3000 }).catch(async (error) => {
        if (await page.locator("[data-building]").count()) throw error;
      });
    await page.waitForFunction(() => !document.querySelector("[data-building]"), null, { timeout: 90000 });
    const clip = await page.evaluate(() =>
      Array.from(document.querySelectorAll("canvas"))
        .map((c) => c.getBoundingClientRect())
        .sort((a, b) => b.width * b.height - a.width * a.height)[0]
        .toJSON(),
    );
    assert(clip.width > 100 && clip.height > 100, id);
    for (const [i, system] of systems.entries()) {
      if (category === "Airplanes") {
        if (i < 2)
          await page.evaluate((xray) => {
            for (const b of document.querySelectorAll(".toolbar .tb")) {
              if (b.textContent === "Labels" && b.getAttribute("aria-pressed") === "true") b.click();
              if (b.textContent === "X-ray" && (b.getAttribute("aria-pressed") === "true") !== xray) b.click();
            }
          }, i === 1);
        const item = page.locator(".syslist button").nth(i);
        assert.equal(await item.locator(".nm").innerText(), system.name);
        if (i) await item.click();
        await page.waitForFunction(
          (n) => document.querySelectorAll(".syslist button")[n].getAttribute("aria-current") === "true",
          i,
        );
      }
      if (category === "Engines" && i) {
        // Engine groups are web visibility controls, not individual routes.
        await page.waitForSelector("#part-" + system.id, { state: "attached" });
        await page.evaluate((group) => {
          for (const c of document.querySelectorAll(".eng-parts input"))
            if (c.checked !== (c.id === "part-" + group)) c.click();
        }, system.id);
        await page.waitForFunction(
          (group) =>
            Array.from(document.querySelectorAll(".eng-parts input:checked"))
              .map((x) => x.id)
              .join("") ===
            "part-" + group,
          system.id,
        );
      }
      // Let the authored camera transition settle after a rail selection.
      await page.waitForTimeout(category === "Airplanes" ? 1000 : 500);
      await page.screenshot({ path: join(web, id + "-" + system.id + ".png"), clip });
    }
    assert.deepEqual(errors, [], id);
    console.log(id, systems.length);
  } finally {
    await page.close();
  }
}

if (server !== "--reuse") {
  const browser = await chromium.launch({
    channel: "chromium",
    args: process.platform === "darwin" ? ["--use-angle=metal"] : [],
  });
  try {
    for (const model of models) await capture(browser, model);
  } finally {
    await browser.close();
  }
}

const batchSize = 24,
  w = 210,
  h = 160;
for (let start = 0; start < views.length; start += batchSize) {
  const batch = views.slice(start, start + batchSize);
  const sheet = createCanvas(8 * w, Math.ceil(batch.length / 4) * (h + 26));
  const ctx = sheet.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ctx.fillStyle = "#25272a";
  ctx.font = "14px Arial";
  for (const [i, name] of batch.entries()) {
    const x = 2 * w * (i % 4),
      y = Math.floor(i / 4) * (h + 26);
    ctx.fillText(name, x + 3, y + 18);
    ctx.fillText("Metal   /   Web", x + w - 34, y + 18);
    for (const [j, path] of [native.get(name), join(web, name + ".png")].entries()) {
      const img = await loadImage(path);
      const scale = Math.min(w / img.width, h / img.height);
      const width = img.width * scale,
        height = img.height * scale;
      ctx.drawImage(img, x + j * w + (w - width) / 2, y + 26 + (h - height) / 2, width, height);
    }
  }
  await writeFile(join(output, "comparison-" + (1 + start / batchSize) + ".jpg"), sheet.toBuffer("image/jpeg", 92));
}
console.log(views.length, "paired views");

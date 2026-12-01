import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { AIRCRAFT_IDS } from "@/lib/systems";
import { VIEW_PATHS } from "@/aircraft/metas";
import { ENGINE_IDS } from "@/engines";
import { COMPONENT_IDS } from "@/engines/components";
import { MANEUVERS } from "@/maneuvers";
import { FDR_IDS } from "@/fdr";

// Read through fs below. Listing it to Vite (never loading it) makes it a dependency, so `vitest --changed` reruns this
// file when it changes.
import.meta.glob("../infra/cloudfront/view-rewrite.js");
const source = readFileSync(new URL("../infra/cloudfront/view-rewrite.js", import.meta.url), "utf8");
type Query = Record<string, { value: string; multiValue?: { value: string }[] }>;
const run = (uri: string, querystring: Query = {}) => {
  const request = { uri, querystring, method: "GET", headers: {}, cookies: {} };
  const context = { event: { request } };
  return { request, result: runInNewContext(source + "\nhandler(event);", context) };
};
const paths = VIEW_PATHS.filter((path) => path !== "/");

describe("CloudFront viewer-request view rule", () => {
  it("covers all aircraft/view paths and keeps the copied airplane list current", () => {
    expect(paths).toHaveLength(110);
    expect(paths).toContain("/falcon6x/controls");
    expect(paths).toContain("/sr20/doors");
    expect(runInNewContext(source + "\nAIRCRAFT_IDS;")).toEqual(AIRCRAFT_IDS);
  });

  it.each(paths)("serves %s from its exported page with the query untouched", (path) => {
    const query = { fiki: { value: "0" } };
    const { request, result } = run(path, query);
    expect(result).toBe(request);
    expect(result.uri).toBe(`${path}.html`);
    expect(result.querystring).toBe(query);
    expect(result.method).toBe("GET");
  });

  it("serves each engine page's exported .html and keeps the copied engine list current", () => {
    expect(runInNewContext(source + "\nENGINE_IDS;")).toEqual(ENGINE_IDS);
    for (const id of ENGINE_IDS) expect(run(`/engines/${id}`).result.uri).toBe(`/engines/${id}.html`);
    expect(run("/engines/nope").result.uri).toBe("/engines/nope");
  });

  it("serves each component page's exported .html and keeps the copied component list current", () => {
    expect(runInNewContext(source + "\nCOMPONENT_IDS;")).toEqual(COMPONENT_IDS);
    for (const id of COMPONENT_IDS) {
      expect(run(`/components/${id}`).result.uri).toBe(`/components/${id}.html`);
      expect(run(`/components/${id}/`).result.headers.location.value).toBe(`/components/${id}`);
    }
    expect(run("/components/nope").result.uri).toBe("/components/nope");
    expect(run("/components/io390").result.uri).toBe("/components/io390");
  });

  it("serves each flight data replay's exported .html and keeps the copied replay list current", () => {
    expect(runInNewContext(source + "\nFDR_IDS;")).toEqual(FDR_IDS);
    for (const id of FDR_IDS) {
      expect(run(`/fdr/${id}`).result.uri).toBe(`/fdr/${id}.html`);
      expect(run(`/fdr/${id}/`).result.headers.location.value).toBe(`/fdr/${id}`);
    }
    expect(run("/fdr/nope").result.uri).toBe("/fdr/nope");
    expect(run(`/fdr/${COMPONENT_IDS[0]}`).result.uri).toBe(`/fdr/${COMPONENT_IDS[0]}`);
    expect(run(`/components/${FDR_IDS[0]}`).result.uri).toBe(`/components/${FDR_IDS[0]}`);
  });

  it.each(MANEUVERS)("serves the exported maneuver $id and canonicalizes its trailing slash", ({ id }) => {
    const path = `/maneuvers/${id}`;
    expect(run(path).result.uri).toBe(path + ".html");
    expect(run(path + "/").result.headers.location.value).toBe(path);
    expect(run("/maneuvers/unknown").result.uri).toBe("/maneuvers/unknown");
  });

  it("maps an unknown system to a file the export doesn't have, so the origin answers 404", () => {
    expect(run("/sr22t/bogus").result.uri).toBe("/sr22t/bogus.html");
  });

  it.each(["/sr22t/", "/sr22t/electrical/"])("redirects %s with encoded and repeated queries intact", (uri) => {
    const { request, result } = run(uri, {
      fiki: { value: "0" },
      "a%20b": { value: "x%2Fy", multiValue: [{ value: "x%2Fy" }, { value: "z+q" }] },
      empty: { value: "" },
    });
    expect(result.statusCode).toBe(308);
    expect(result.headers.location.value).toBe(uri.slice(0, -1) + "?fiki=0&a%20b=x%2Fy&a%20b=z+q&empty=");
    expect(request.uri).toBe(uri);
  });

  it("escapes raw query separators and control characters in names and repeated values", () => {
    const { result } = run("/sr22t/", {
      "a&b=\r\n": { value: "x&y=\r\n#% café", multiValue: [{ value: "x&y=\r\n#% café" }, { value: "😀" }] },
      encoded: { value: "x%26y%0D%0A" },
      plus: { value: "+%2B" },
    });
    expect(result.headers.location.value).toBe(
      "/sr22t?a%26b%3D%0D%0A=x%26y%3D%0D%0A%23%25%20caf%C3%A9&a%26b%3D%0D%0A=%F0%9F%98%80&encoded=x%26y%0D%0A&plus=+%2B",
    );
    expect(result.headers.location.value).not.toMatch(/[\r\n]/);
  });

  it.each(AIRCRAFT_IDS)("redirects both trailing-slash forms for %s without an empty query suffix", (ac) => {
    for (const uri of [`/${ac}/`, `/${ac}/bogus/`]) {
      expect(run(uri).result.headers.location.value).toBe(uri.slice(0, -1));
    }
  });

  it.each([
    "/",
    "/nope",
    "/electrical",
    "/sr22t/electrical/extra",
    "/_next/static/chunks/x.js",
    "/index.txt",
    "/icon.svg",
    "/sw.js",
    "/manifest.webmanifest",
    "/offline-manifest.json",
    "/icons/apple-touch-icon.png",
    `/_next/static/offline/${"a".repeat(64)}/sr20.html`,
    `/_next/static/offline/${"a".repeat(64)}/sr20.rsc`,
    "/nope/",
    "/nope/electrical/",
    "/sr22t//",
    "/SR22T/electrical",
    "/sr22t.html",
    "/sr22t.txt",
    "/sr22t/electrical.html",
    "/sr22t/__next._tree.txt",
    "/sr22t/electrical/__next._tree.txt",
  ])("passes %s through for DefaultRootObject or origin files/404s", (uri) => {
    const { request, result } = run(uri, { fiki: { value: "0" } });
    expect(result).toBe(request);
    expect(result.uri).toBe(uri);
  });
});

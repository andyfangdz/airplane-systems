import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JSDOM } from "jsdom";

// Extract manual text at build time. No markup, event handlers, or frozen instrument
// readings are shipped. The native inspector lays these paragraphs out with Dynamic Type.
export async function references(load) {
  const { FLEET, AircraftContext } = await load("aircraft/index.ts");
  const { useView } = await load("lib/view.ts");
  const text = (node) =>
    node.textContent
      .replace("Tap any item to locate it on the model.", "")
      .replace("Limits above", "Limits")
      .replace("angle-of-attack slider", "angle of attack")
      .replace(/\s+/g, " ")
      .trim();
  const result = {};
  for (const model of FLEET) {
    const entries = {};
    for (const system of model.systems) {
      useView.setState({ ac: model.id, sys: system.id, selectedSys: system.id });
      const panel = createElement(model.panels[system.id]);
      const fragment = JSDOM.fragment(
        renderToStaticMarkup(createElement(AircraftContext.Provider, { value: model }, panel)),
      );
      const facts =
        system.id === "overview"
          ? Array.from(fragment.querySelectorAll("dl.facts dt"), (term) => [text(term), text(term.nextElementSibling)])
          : [];
      const notes = Array.from(fragment.querySelectorAll("ul.notes > li"), text);
      const lead = fragment.querySelector("p.lead");
      entries[system.id] = { facts, notes, lead: system.id !== "overview" && lead ? text(lead) : undefined };
    }
    result[model.id] = entries;
  }
  return result;
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../backyard-garden-design.html", import.meta.url), "utf8");

assert.match(html, /id="plant-editor"/, "page exposes a plant editor panel");
assert.match(html, /id="prompt-output"/, "page exposes an image2 prompt output field");
assert.match(html, /id="generate-prompt"/, "page exposes a prompt generation button");
assert.match(html, /function buildImagePrompt/, "page contains a prompt generation function");
assert.match(html, /data-plant-layer="hydrangea"/, "top plan includes an editable hydrangea layer");
assert.match(html, /data-plant-layer="rose"/, "top plan includes an editable rose layer");
assert.match(html, /data-plant-layer="peony"/, "top plan includes an editable peony layer");
assert.match(html, /data-control="count"/, "editor exposes plant count controls");
assert.match(html, /data-control="enabled"/, "editor exposes plant visibility controls");
assert.match(html, /navigator\.clipboard\.writeText/, "editor can copy the generated prompt");
assert.match(html, /id="custom-plant-form"/, "page exposes a custom plant form");
assert.match(html, /id="custom-plant-layer"/, "top plan includes a custom plant placement layer");
assert.match(html, /id="custom-plant-list"/, "page lists placed custom plants");
assert.match(html, /function addCustomPlant/, "page can add custom plants");
assert.match(html, /function placeCustomPlant/, "page can place custom plants on the plan");
assert.match(html, /function describeCustomPlants/, "generated prompt includes custom plant placements");
assert.match(html, /data-field="plant-name"/, "custom plant form captures plant name");
assert.match(html, /data-field="plant-light"/, "custom plant form captures light and care notes");
assert.match(html, /pointerdown/, "custom plant markers can be repositioned");

console.log("backyard editor structure ok");

# Fixed Backyard Closed-Loop Design

## Goal

Turn the fixed south-facing backyard from an editable 3D concept into a reliable local design loop: arrange plants in space, receive location-specific horticultural feedback, create a structured image-generation brief, compare a manual image validation with the intended plan, and export a first-pass planting pack.

## Scope

This phase keeps one backyard template. It does not add accounts, cloud sync, paid image providers, generic garden uploads, plant retailer inventory, or automatic vision-model scoring.

The scene remains orbitable. In edit mode, the user can drag a cluster or specimen while seeing plantable areas, path clearance, tree-root protection, and retaining-wall setback. Coordinates are template metres and are the source of truth for both rule evaluation and the image brief.

## User Loop

1. Edit in 3D: add/remove a catalog plant, set quantity and color, and drag a cluster or specimen.
2. Receive a live evaluation. A warning identifies the plant/location responsible and can focus its scene target.
3. Save a named version. It persists geometry, rule evaluation, brief, prompt, and validation records.
4. Copy the structured brief and a ChatGPT Plus instruction. The external agent reconciles spatial constraints and returns a refined image prompt; the user pastes it back into the version.
5. Upload/link a generated image, select a verdict (`matches`, `needs-revision`, or `reference-only`), and record discrepancy tags.
6. Compare versions by score, warnings, plant/count changes, and validation verdicts. Export the preferred version's planting pack.

## Data and Rules

The template gains rectangle/circle spatial areas: plantable zones plus stair/path, plum-root, and retaining-wall exclusions. Plant profiles gain numeric mature height/spread, recommended spacing, and estimated unit cost.

Each selected plant has cluster and specimen coordinates. The evaluator derives the actual zone from every coordinate, tests path/root/setback conflicts and mature-spread overlap, and returns target IDs with each warning. The existing `zoneId` remains a preferred zone, not the sole placement truth.

Hard warnings: outside plantable area, path/stair conflict, root-zone conflict, wall-setback conflict, actual-zone light mismatch, and mature-spread overlap.

Soft suggestions: water/soil mismatch, low cluster spacing, weak winter structure, too much maintenance, and seasonal gaps. Scores are `lightFit`, `waterFit`, `soilFit`, `seasonalInterest`, `maintenance`, and `structureLayering`.

Custom existing plants remain decorative and visibly unverified; they are excluded from the planting pack unless represented by a catalog profile.

## Image Validation

There is no paid API call. Each saved version receives a deterministic structured design brief and fallback prompt. The manual ChatGPT Plus handoff is explicit and persisted alongside the resulting refined prompt.

Validation records support a URL or local upload, source, verdict, notes, and tags from `layout`, `scale`, `plant-identity`, `season`, and `hardscape`. The UI renders validation cards under the version.

## Planting Pack

The preferred version produces an advisory pack with supported plant name, count, recommended and actual spacing, actual zone, estimated cost range, and installation notes. Hard warnings remain visible in the pack.

## Acceptance Criteria

- Moving a plant over a path, root zone, unsuitable-light zone, or another mature specimen changes the evaluation immediately.
- A supported catalog plant can be added, placed, saved in a named version, and restored.
- A saved version exposes a structured brief and a manual ChatGPT Plus prompt workflow.
- An uploaded/linked image with verdict persists and is rendered after reload.
- Two versions can be compared without restoring either one.
- A version with no hard warnings returns a planting pack with cost and spacing data.


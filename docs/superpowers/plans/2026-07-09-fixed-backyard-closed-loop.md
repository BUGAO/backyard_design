# Fixed Backyard Closed-Loop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the fixed backyard support spatially valid planting decisions, manual AI-image validation, version comparison, and an advisory planting pack.

**Architecture:** Extend the Go domain with template geometry, spatial rule targets, image-validation records, design briefs, and planting packs. The React workbench stays API-driven: the 3D scene receives constraint overlays and live evaluation, while focused panels expose plant selection, validation review, comparison, and execution data.

**Tech Stack:** Go 1.24+, modernc SQLite, React 18, Vite, Vitest, React Testing Library, Three.js / React Three Fiber.

## Global Constraints

- Keep the single `south-backyard-v1` template; no account, cloud, or paid image provider work.
- Use `GOTOOLCHAIN=local`; remain compatible with Go 1.24.7.
- Keep prompt generation deterministic; ChatGPT Plus stays an explicit manual workflow.
- Write a failing test before each production behavior change and run it red before implementing.
- Preserve the existing orbit/edit interaction.

---

### Task 1: Spatial Template and Horticultural Rules

**Files:**
- Modify: `internal/domain/types.go`, `internal/catalog/catalog.go`, `internal/rules/rules.go`, `internal/rules/rules_test.go`
- Create: `internal/spatial/spatial.go`, `internal/spatial/spatial_test.go`
- Modify: `internal/api/api_test.go`

**Interfaces:**
- Produces `spatial.ResolvePosition(template, x, z) domain.SpatialLocation`.
- Extends `RuleMessage` with related plant, specimen, and feature IDs.
- Extends profiles with mature dimensions, spacing, and estimated unit cost.

- [ ] **Step 1: Write failing geometry tests**

```go
func TestResolvePositionClassifiesPlantableAndExcludedAreas(t *testing.T) {
    template := catalog.DefaultGardenTemplate()
    require.Equal(t, "sunny-side-beds", ResolvePosition(template, -3.2, -0.5).ZoneID)
    require.Equal(t, "stair-path", ResolvePosition(template, 0, 0.8).FeatureID)
    require.Equal(t, "plum-root-zone", ResolvePosition(template, 0, -2).FeatureID)
}
```

- [ ] **Step 2: Confirm RED**

Run: `GOTOOLCHAIN=local go test ./internal/spatial -run TestResolvePositionClassifiesPlantableAndExcludedAreas -count=1`

- [ ] **Step 3: Implement fixed rectangles/circles and resolver**

Add `SpatialArea` and `SpatialLocation`; populate sunny beds, upper shade bed, wall edge, lawn edge, stairs, root zone, and wall setback; resolve exclusions before plantable zones.

- [ ] **Step 4: Write failing spatial-rule tests**

```go
func TestEvaluateReportsMatureSpreadOverlap(t *testing.T) {
    state := catalog.DefaultDesignState()
    state.Plants[1].Specimens = []domain.PlantSpecimen{{ID: "rose-1", X: -3, Z: -.5}, {ID: "rose-2", X: -3.1, Z: -.5}}
    result := Evaluate(state, catalog.DefaultPlants(), catalog.DefaultGardenTemplate())
    require.Contains(t, codes(result.HardWarnings), "mature_spread_overlap")
}
```

Cover path, root, actual-zone light, and soil-fit cases in separate tests.

- [ ] **Step 5: Confirm RED**

Run: `GOTOOLCHAIN=local go test ./internal/rules -run TestEvaluate -count=1`

- [ ] **Step 6: Implement spatial evaluation**

Evaluate every specimen; calculate pairwise mature-spread overlap; derive actual zones; add `soilFit`; make pH affect it instead of `waterFit`; emit stable targets.

- [ ] **Step 7: Verify and commit**

Run: `GOTOOLCHAIN=local go test ./internal/spatial ./internal/rules ./internal/api -count=1`

```bash
git add internal/domain internal/catalog internal/spatial internal/rules internal/api
git commit -m "feat: evaluate spatial garden constraints"
```

### Task 2: Brief, Validation Persistence, and Planting-Pack API

**Files:**
- Modify: `internal/domain/types.go`, `internal/store/store.go`, `internal/api/router.go`, `internal/prompts/prompts.go`
- Create: `internal/brief/brief.go`, `internal/brief/brief_test.go`, `internal/planting/pack.go`, `internal/planting/pack_test.go`
- Modify: `internal/store/store_test.go`, `internal/api/api_test.go`, `internal/prompts/prompts_test.go`

**Interfaces:**
- `brief.Build(snapshot, plants, template, evaluation) domain.DesignBrief`
- `planting.BuildPack(snapshot, plants, template, evaluation) domain.PlantingPack`
- `GET/POST /api/versions/{id}/image-validations`
- `GET /api/versions/{id}/planting-pack`

- [ ] **Step 1: Write a failing validation persistence test**

```go
func TestImageValidationRoundTrip(t *testing.T) {
    saved, err := store.CreateImageValidation(version.ID, "manual-url", "saved", "https://example.test/garden.png", "matches", []string{"layout"}, "matches")
    require.NoError(t, err)
    require.Equal(t, "matches", saved.Verdict)
    require.Len(t, store.ListImageValidations(version.ID), 1)
}
```

- [ ] **Step 2: Confirm RED**

Run: `GOTOOLCHAIN=local go test ./internal/store -run TestImageValidationRoundTrip -count=1`

- [ ] **Step 3: Add validation migration and list route**

Persist verdict and tags as JSON with backward-compatible migration. Add a list method and API validation for source, verdict, and allowed tags.

- [ ] **Step 4: Write failing brief and pack tests**

```go
func TestBuildBriefIncludesSpecimenPlacementAndConstraints(t *testing.T) { /* assert positions, root/path constraints, warnings */ }
func TestBuildPackFlagsHardWarningsAndTotalsCosts(t *testing.T) { /* assert advisory warning and total range */ }
```

- [ ] **Step 5: Confirm RED**

Run: `GOTOOLCHAIN=local go test ./internal/brief ./internal/planting -count=1`

- [ ] **Step 6: Implement brief, fallback prompt, and pack**

Brief contains active species, positions, actual zones, visual intent, exclusions, and negative constraints. Pack contains supported species only, count, recommended/actual spacing, costs, and installation notes.

- [ ] **Step 7: Add upload support and verify**

Support multipart upload under `/api/versions/{id}/image-validations/upload`, serve `/uploads/`, and preserve URL attachment.

Run: `GOTOOLCHAIN=local go test ./... -count=1`

```bash
git add internal
git commit -m "feat: add garden validation and planting pack APIs"
```

### Task 3: Constraint-Aware 3D Editing and Plant Palette

**Files:**
- Modify: `src/features/design-workbench/GardenScene.jsx`, `src/features/design-workbench/Workbench.jsx`, `src/features/design-workbench/fixtures.js`, `src/styles.css`, `src/app/apiClient.js`
- Modify: `src/features/design-workbench/GardenScene.test.jsx`, `src/features/design-workbench/Workbench.test.jsx`

**Interfaces:**
- Consumes template geometry and target-bearing evaluations.
- Produces live evaluation after state changes, rule target focus, plant addition/removal, and edit-only constraint overlays.

- [ ] **Step 1: Write failing React tests**

```jsx
test("shows a path warning after moving a plant into stair clearance", async () => { /* enter Edit, move, expect warning */ })
test("adds a catalog plant to the editable design", async () => { /* choose palette item, expect selection */ })
```

- [ ] **Step 2: Confirm RED**

Run: `npm test -- --run src/features/design-workbench/Workbench.test.jsx`

- [ ] **Step 3: Render constraint overlays**

In edit mode render translucent plantable areas, root-zone ring, path/stair clearances, and mature footprint circles. A selected warning highlights its target without changing camera edit mode.

- [ ] **Step 4: Add palette and debounced live evaluation**

Expose catalog plants that are absent; add at a safe preferred location; allow remove/restore. Evaluate after edits with a 250ms debounce; keep saving explicit.

- [ ] **Step 5: Verify and commit**

Run: `npm test -- --run src/features/design-workbench && npm run build`

```bash
git add src
git commit -m "feat: add constraint-aware garden editing"
```

### Task 4: Validation Review, Comparison, and Execution UI

**Files:**
- Modify: `src/features/design-workbench/Workbench.jsx`, `src/app/apiClient.js`, `src/styles.css`
- Create: `src/features/design-workbench/VersionReview.jsx`, `src/features/design-workbench/PlantingPack.jsx`
- Create: `src/features/design-workbench/VersionReview.test.jsx`, `src/features/design-workbench/PlantingPack.test.jsx`

**Interfaces:**
- Consumes brief, refined prompt, validation list, and planting-pack responses.
- Produces image cards with verdict/tags, non-destructive version comparison, and printable pack.

- [ ] **Step 1: Write failing review tests**

```jsx
test("persists and reloads a validation verdict with discrepancy tags", async () => { /* create and assert card */ })
test("compares two versions by score and plant count", async () => { /* select baseline and assert delta */ })
test("renders an advisory planting pack when hard warnings remain", async () => { /* assert warning */ })
```

- [ ] **Step 2: Confirm RED**

Run: `npm test -- --run src/features/design-workbench/VersionReview.test.jsx src/features/design-workbench/PlantingPack.test.jsx`

- [ ] **Step 3: Implement manual agent handoff**

Show copyable structured brief and ChatGPT Plus instruction, editable refined prompt, URL/upload controls, verdict segmented control, tags, and persisted cards.

- [ ] **Step 4: Implement comparison and pack panels**

Choose a baseline without restoring it; show score deltas, plant count changes, hard warnings, verdicts, and printable pack content.

- [ ] **Step 5: Verify and commit**

Run: `npm test -- --run && npm run build`

```bash
git add src
git commit -m "feat: close garden validation loop"
```

### Task 5: Full Verification and Documentation

**Files:**
- Modify: `README.md`, `scripts/verify-scene.mjs`
- Create: `scripts/closed-loop-smoke.mjs`

- [ ] **Step 1: Write a failing smoke assertion**

```js
await expect(page.getByRole("button", { name: /Copy design brief/i })).toBeVisible()
await expect(page.getByRole("heading", { name: /Planting pack/i })).toBeVisible()
```

- [ ] **Step 2: Confirm RED**

Run: `node scripts/closed-loop-smoke.mjs`

- [ ] **Step 3: Add smoke flow and README instructions**

Document the manual ChatGPT Plus brief-to-prompt workflow and advisory pack. The smoke script covers edit, evaluate, version, validation, restore, compare, and pack.

- [ ] **Step 4: Verify and commit**

Run: `GOTOOLCHAIN=local go test ./... && npm test -- --run && npm run build && node scripts/verify-scene.mjs && node scripts/closed-loop-smoke.mjs`

```bash
git add README.md scripts
git commit -m "test: verify garden design closed loop"
```

## Plan Self-Review

- Tasks 1-4 cover spatial rules, live feedback, validation review, version comparison, and the planting pack.
- The one-template/no-paid-provider boundary is explicit.
- Every production behavior is preceded by a focused red-green test; Task 5 runs complete verification.


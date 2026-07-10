# Garden Design Workbench

A local-first MVP for iterating a fixed south-facing backyard garden design.

The app is split into:

- Go API + SQLite storage for designs, immutable versions, spatial horticultural rules, structured image briefs, validation records, and planting packs.
- React/Vite frontend for editing the garden plan, reviewing live rule feedback, comparing versions, using a manual ChatGPT image workflow, and preparing a planting pack.

## Run Locally

macOS:

```bash
./scripts/local-test-macos.sh
```

Windows PowerShell:

```powershell
.\scripts\local-test-windows.ps1
```

Both scripts install npm dependencies when `node_modules` is missing, start the Go API, start the Vite frontend, and stop both processes when you exit the script.

The macOS script uses the local Go toolchain only. If `GOROOT/bin/go` exists, it prefers that binary so version managers such as gvm stay in control; it also sets `GOTOOLCHAIN=local` to avoid automatic Go toolchain downloads.

Manual startup:

```bash
go run ./cmd/server
npm run dev
```

Open the Vite URL shown by `npm run dev`. The frontend proxies `/api` to `http://127.0.0.1:8080`.

## Test

```bash
go test ./...
npm test
npm run build
```

With the local API and Vite server running, the browser checks are also available:

```bash
npm run verify:scene
npm run verify:closed-loop
```

## AI Image Validation

The MVP does not call paid image APIs. Save a version, copy its design brief or the ready-made ChatGPT handoff, and use ChatGPT Plus to turn the spatial brief into a refined image prompt. Paste that refined prompt back into the selected version, generate the image manually, then attach its URL with a verdict and discrepancy tags.

Rules use the fixed backyard's true scene coordinates: plantable beds, central stairs, plum-tree root protection zone, retaining-wall setback, mature spread, light, water, soil, seasonal coverage, and maintenance. The planting pack is advisory; hard warnings should be resolved before using it for installation or purchasing.

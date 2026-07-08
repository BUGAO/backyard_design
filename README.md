# Garden Design Workbench

A local-first MVP for iterating a fixed south-facing backyard garden design.

The app is split into:

- Go API + SQLite storage for designs, versions, rule evaluation, prompt generation, and image-validation records.
- React/Vite frontend for editing the garden plan, reviewing rule feedback, saving versions, copying prompts, and attaching manual/mock image validation.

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

## AI Image Validation

The MVP does not call paid image APIs. Use the generated prompt with ChatGPT Plus manually, then attach the resulting image URL or note to the saved version. The backend includes a mock provider boundary for future OpenAI, fal.ai, or Replicate integration.

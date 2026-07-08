import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

describe("local test launcher scripts", () => {
  test("provide macOS and Windows launchers for the Go API and Vite UI", () => {
    const macos = readFileSync("scripts/local-test-macos.sh", "utf8");
    const windows = readFileSync("scripts/local-test-windows.ps1", "utf8");

    for (const script of [macos, windows]) {
      expect(script).toContain("cmd/server");
      expect(script).toContain("npm");
      expect(script).toContain("run");
      expect(script).toContain("dev");
      expect(script).toContain("127.0.0.1");
      expect(script).toContain("5173");
    }
    expect(macos).toContain("GOTOOLCHAIN=local");
    expect(macos).toContain('GOROOT');
    expect(macos).toContain('/bin/go');
  });
});

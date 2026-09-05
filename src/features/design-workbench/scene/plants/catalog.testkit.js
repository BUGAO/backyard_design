import { readFileSync } from "node:fs";
import path from "node:path";

// 测试工具：目录物种的唯一来源是 Go 端 internal/catalog/catalog.go，直接从源码抽 ID / CommonName / Type / Form / 成株尺寸，
// 配方表与体型预算漏掉任何一种都会在 recipes.test / parts.test 里失败。
// vitest 在仓库根目录运行（jsdom 环境下 import.meta.url 不是 file: 方案），所以按 cwd 定位 Go 源码。
const CATALOG_PATH = path.resolve(process.cwd(), "internal/catalog/catalog.go");

// 每个物种一行；InterestMonths 里有 "}"，所以 DisplayColor 之后用不跨行的 .*? 找到尺寸字段
const ENTRY =
  /\{ID:\s*"([a-z-]+)",\s*CommonName:\s*"([^"]+)",\s*Label:\s*"[^"]*",\s*Type:\s*"([a-z]+)"(?:,\s*Form:\s*"([a-z-]+)")?,\s*DisplayColor:\s*"(#[0-9a-fA-F]{6})".*?MatureHeightM:\s*([\d.]+),\s*MatureSpreadM:\s*([\d.]+)/g;

export function readCatalogPlants() {
  const source = readFileSync(CATALOG_PATH, "utf8");
  return Array.from(source.matchAll(ENTRY), (match) => ({
    id: match[1],
    commonName: match[2],
    type: match[3],
    form: match[4] || "",
    displayColor: match[5].toLowerCase(),
    matureHeightM: Number(match[6]),
    matureSpreadM: Number(match[7])
  }));
}

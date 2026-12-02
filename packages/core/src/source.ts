// The identity of a source bundle: one hash that every verifier and reader computes the same way.
import { createHash } from "node:crypto"
import type { Hash } from "./registry"

/**
 * JSON with object keys sorted at every level and no whitespace. Two bundles that differ only in
 * key order or formatting serialize identically; any other difference changes the bytes.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`
  }
  if (typeof value === "number" && !Number.isFinite(value)) throw new Error("JSON cannot represent this number.")
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    throw new Error(`JSON cannot represent a ${typeof value}.`)
  }
  return JSON.stringify(value)
}

/** SHA-256 of the canonical JSON of a source bundle: the `source_hash` attestations are about. */
export function sourceHash(bundle: unknown): Hash {
  return `0x${createHash("sha256").update(canonicalJson(bundle), "utf8").digest("hex")}`
}

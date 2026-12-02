import { describe, expect, it } from "vitest"
import { canonicalJson, sourceHash, tamperSource } from "../src"

const bundle = {
  compilerVersion: "0.8.17+commit.8df45f5f",
  contract: "a/A.sol:A",
  input: {
    language: "Solidity",
    sources: { "a/A.sol": { content: "require(owner == msg.sender);" }, "a/B.sol": { content: "library B {}" } },
    settings: { optimizer: { enabled: true, runs: 200 } },
  },
}

describe("canonicalJson", () => {
  it("sorts keys at every level and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { f: 2, e: 3 }], c: null } })).toBe('{"a":{"c":null,"d":[1,{"e":3,"f":2}]},"b":1}')
  })

  it("refuses values JSON cannot carry", () => {
    expect(() => canonicalJson({ a: 1n })).toThrow()
    expect(() => canonicalJson({ a: Number.NaN })).toThrow()
  })
})

describe("sourceHash", () => {
  it("does not depend on key order", () => {
    const reordered = { input: { settings: bundle.input.settings, sources: bundle.input.sources, language: "Solidity" }, contract: bundle.contract, compilerVersion: bundle.compilerVersion }
    expect(sourceHash(reordered)).toBe(sourceHash(bundle))
    expect(sourceHash(bundle)).toMatch(/^0x[0-9a-f]{64}$/)
  })

  it("changes with any change to the source", () => {
    expect(sourceHash(tamperSource(bundle, "msg.sender", "tx.origin"))).not.toBe(sourceHash(bundle))
  })
})

describe("tamperSource", () => {
  it("changes exactly the one occurrence and leaves everything else alone", () => {
    const tampered = tamperSource(bundle, "owner == msg.sender", "owner == tx.origin")
    expect(tampered.input.sources["a/A.sol"]?.content).toBe("require(owner == tx.origin);")
    expect(tampered.input.sources["a/B.sol"]).toEqual(bundle.input.sources["a/B.sol"])
    expect(bundle.input.sources["a/A.sol"]?.content).toBe("require(owner == msg.sender);")
  })

  it("refuses text that is absent or occurs more than once", () => {
    expect(() => tamperSource(bundle, "tx.origin", "x")).toThrow("occurs 0 times")
    const twice = { ...bundle, input: { ...bundle.input, sources: { "a/A.sol": { content: "x x" } } } }
    expect(() => tamperSource(twice, "x", "y")).toThrow("occurs 2 times")
  })
})

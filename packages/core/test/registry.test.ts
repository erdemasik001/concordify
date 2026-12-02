// The TypeScript side must produce and read exactly the bytes the contract's own tests pin.
import { readFileSync } from "node:fs"
import { Parameter } from "@concordium/web-sdk"
import { describe, expect, it } from "vitest"
import { type AttestInput, canonicalAddress, decodeEvent, encodeAttest } from "../src"

const schema = Uint8Array.from(
  Buffer.from(readFileSync(new URL("../../../contracts/artifacts/attestation_registry.schema.b64", import.meta.url), "utf8"), "base64"),
).buffer

const SEPOLIA = "eip155:11155111"
const ENS = "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e"
const u32 = (value: number) => Buffer.from(Uint32Array.of(value).buffer)
const u64 = (value: bigint) => Buffer.from(BigUint64Array.of(value).buffer)
const text = (value: string) => Buffer.concat([u32(Buffer.byteLength(value)), Buffer.from(value)])

const input: AttestInput = {
  targetChain: SEPOLIA,
  address: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
  codeHash: `0x${"c0".repeat(32)}`,
  sourceHash: `0x${"50".repeat(32)}`,
  verdict: "Mismatch",
  agentRegistry: { index: 12802n, subindex: 0n },
  agentTokenId: 7n,
  evidenceUri: "https://example.org/evidence/1.json",
  compiler: "solc 0.8.17+commit.8df45f5f",
}

describe("encodeAttest", () => {
  it("serializes the parameter in the contract's layout, with the EVM address lowercased", () => {
    const expected = Buffer.concat([
      text(SEPOLIA),
      text(ENS),
      Buffer.alloc(32, 0xc0),
      Buffer.alloc(32, 0x50),
      Buffer.of(2),
      u64(12802n),
      u64(0n),
      u64(7n),
      text(input.evidenceUri),
      text(input.compiler),
    ])
    expect(Buffer.from(Parameter.toBuffer(encodeAttest(schema, input))).toString("hex")).toBe(expected.toString("hex"))
  })

  it("refuses hashes that are not 32 bytes of lowercase hex", () => {
    for (const codeHash of ["0x1234", `0x${"C0".repeat(32)}`, "c0".repeat(32)]) {
      expect(() => encodeAttest(schema, { ...input, codeHash: codeHash as `0x${string}` })).toThrow("codeHash")
    }
  })

  it("refuses a verdict the contract does not know", () => {
    expect(() => encodeAttest(schema, { ...input, verdict: "Verified" as never })).toThrow("Unknown verdict")
  })
})

describe("canonicalAddress", () => {
  it("lowercases EVM addresses and leaves other chains' addresses alone", () => {
    expect(canonicalAddress(SEPOLIA, "0xABCdef")).toBe("0xabcdef")
    expect(canonicalAddress("ccd:4221332d34e1694168c2a0c0b3fd0f27", "AbC")).toBe("AbC")
  })
})

describe("decodeEvent", () => {
  const attester = Buffer.alloc(32, 2)
  const attested = Buffer.concat([
    Buffer.of(0),
    u64(3n),
    text(SEPOLIA),
    text(ENS),
    Buffer.alloc(32, 0xc0),
    Buffer.alloc(32, 0x50),
    Buffer.of(2),
    u64(12802n),
    u64(0n),
    u64(7n),
    attester,
  ])

  it("reads an Attested event", () => {
    expect(decodeEvent(attested)).toMatchObject({
      type: "Attested",
      id: 3n,
      targetChain: SEPOLIA,
      address: ENS,
      codeHash: input.codeHash,
      sourceHash: input.sourceHash,
      verdict: "Mismatch",
      agentRegistry: { index: 12802n, subindex: 0n },
      agentTokenId: 7n,
    })
  })

  it("reads an AgentRegistryUpdated event", () => {
    const bytes = Buffer.concat([Buffer.of(1), u64(99n), u64(0n)])
    expect(decodeEvent(bytes)).toEqual({ type: "AgentRegistryUpdated", agentRegistry: { index: 99n, subindex: 0n } })
  })

  it("answers undefined for bytes that are not one of its events", () => {
    expect(decodeEvent(Buffer.of(7, 1, 2))).toBeUndefined()
    expect(decodeEvent(attested.subarray(0, 40))).toBeUndefined()
    expect(decodeEvent(new Uint8Array())).toBeUndefined()
  })
})

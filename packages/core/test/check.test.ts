import { describe, expect, it } from "vitest"
import { type Attestation, type CheckDependencies, checkContract, type FactSources, type Hash, type Policy } from "../src"

const REGISTRY = { index: 12802n, subindex: 0n }
const SOURCE = `0x${"aa".repeat(32)}` as Hash
const CODE = `0x${"cc".repeat(32)}` as Hash
const policy: Policy = { trustedRegistries: [REGISTRY], now: new Date("2026-12-03T00:00:00Z") }
const target = { targetChain: "eip155:11155111", address: "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e" }

const attestation = (attester: string, tokenId: bigint, verdict: Attestation["verdict"]): Attestation => ({
  id: tokenId,
  ...target,
  codeHash: CODE,
  sourceHash: SOURCE,
  verdict,
  agentRegistry: REGISTRY,
  agentTokenId: tokenId,
  evidenceUri: "",
  compiler: "",
  attester,
  timestamp: new Date(0),
})

const honest: FactSources = {
  agentOf: async (_registry, tokenId) => ({ owner: ({ 1: "a", 2: "b", 3: "evil" } as Record<string, string>)[tokenId.toString()] ?? "?", status: "Active" }),
  validBadgeTokens: async (account) => new Set(({ a: [1n], b: [2n], evil: [3n] } as Record<string, bigint[]>)[account] ?? []),
  credentials: async () => [{ identityProvider: 0, validTo: "203612" }],
}

const deps = (overrides: Partial<CheckDependencies> = {}): CheckDependencies => ({
  codeHash: async () => CODE,
  attestationsFor: async () => [attestation("a", 1n, "FullMatch"), attestation("b", 2n, "FullMatch"), attestation("evil", 3n, "Mismatch")],
  facts: honest,
  ...overrides,
})

const failing = async (): Promise<never> => {
  throw new Error("unreachable")
}

describe("checkContract", () => {
  it("computes the verdict from facts looked up for every attester", async () => {
    const result = await checkContract(deps(), target, policy)
    expect(result).toMatchObject({ answered: true, status: "Disputed", codeHash: CODE, attestationCount: 3 })
  })

  it("does not count an agent whose badge the badge service does not list as valid", async () => {
    const facts = { ...honest, validBadgeTokens: async (account: string) => new Set(account === "evil" ? [] : (await honest.validBadgeTokens(account))) }
    expect((await checkContract(deps({ facts }), target, policy)).status).toBe("Verified")
  })

  it("fails closed when any single lookup fails, instead of skipping that attester", async () => {
    // If the dishonest attester's lookup were skipped, the verdict would wrongly become Verified.
    const cases: Partial<CheckDependencies>[] = [
      { codeHash: failing },
      { attestationsFor: failing },
      { facts: { ...honest, agentOf: async (r, id) => (id === 3n ? failing() : honest.agentOf(r, id)) } },
      { facts: { ...honest, validBadgeTokens: async (a) => (a === "evil" ? failing() : honest.validBadgeTokens(a)) } },
      { facts: { ...honest, credentials: async (a) => (a === "evil" ? failing() : honest.credentials(a)) } },
    ]
    for (const overrides of cases) {
      expect(await checkContract(deps(overrides), target, policy)).toEqual({ answered: false, status: "Unverified", error: "unreachable" })
    }
  })

  it("does not look up agents in registries the reader does not trust", async () => {
    const elsewhere = { ...attestation("a", 1n, "FullMatch"), agentRegistry: { index: 1n, subindex: 0n } }
    const result = await checkContract(deps({ attestationsFor: async () => [elsewhere], facts: { ...honest, agentOf: failing } }), target, policy)
    expect(result).toMatchObject({ answered: true, status: "Unverified" })
  })
})

import { describe, expect, it } from "vitest"
import {
  type AgentFacts,
  type Attestation,
  agentKey,
  computeVerdict,
  type Facts,
  type Hash,
  type Policy,
} from "../src"

const REGISTRY = { index: 12802n, subindex: 0n }
const ELSEWHERE = { index: 1n, subindex: 0n }
const TRUE_SOURCE = `0x${"aa".repeat(32)}` as Hash
const TAMPERED = `0x${"bb".repeat(32)}` as Hash
const policy: Policy = { trustedRegistries: [REGISTRY], now: new Date("2026-12-03T00:00:00Z") }

let nextId = 0n
function attestation(attester: string, tokenId: bigint, verdict: Attestation["verdict"], sourceHash = TRUE_SOURCE): Attestation {
  return {
    id: nextId++,
    targetChain: "eip155:11155111",
    address: "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e",
    codeHash: `0x${"cc".repeat(32)}`,
    sourceHash,
    verdict,
    agentRegistry: REGISTRY,
    agentTokenId: tokenId,
    evidenceUri: "",
    compiler: "",
    attester,
    timestamp: new Date(0),
  }
}

const good = (owner: string): AgentFacts => ({
  agent: { owner, status: "Active" },
  badgeValid: true,
  ownerCredentials: [{ identityProvider: 0, validTo: "203612" }],
})

/** Verifiers a, b, c and evil, each owning one agent with everything in order. */
function world(overrides: Record<string, Partial<AgentFacts>> = {}): Facts {
  const facts: Facts = new Map()
  for (const [account, token] of [["a", 1n], ["b", 2n], ["c", 3n], ["evil", 4n]] as const) {
    facts.set(agentKey(REGISTRY, token), { ...good(account), ...overrides[account] })
  }
  return facts
}

const status = (attestations: Attestation[], facts = world(), source?: Hash) =>
  computeVerdict(attestations, facts, policy, source).status

describe("computeVerdict", () => {
  it("is Unverified with no attestations", () => {
    expect(status([])).toBe("Unverified")
  })

  it("is Verified when two distinct accounts match and none mismatches", () => {
    expect(status([attestation("a", 1n, "FullMatch"), attestation("b", 2n, "FullMatch")])).toBe("Verified")
    expect(status([attestation("a", 1n, "FullMatch"), attestation("b", 2n, "PartialMatch")])).toBe("Verified")
  })

  it("is WeaklyVerified with a single match", () => {
    expect(status([attestation("a", 1n, "FullMatch")])).toBe("WeaklyVerified")
  })

  it("is Disputed when the same source is both matched and mismatched", () => {
    const tampered = [
      attestation("a", 1n, "Mismatch", TAMPERED),
      attestation("b", 2n, "Mismatch", TAMPERED),
      attestation("c", 3n, "Mismatch", TAMPERED),
      attestation("evil", 4n, "FullMatch", TAMPERED),
    ]
    expect(status(tampered, world(), TAMPERED)).toBe("Disputed")
  })

  it("is Mismatch when every counted attestation says no", () => {
    expect(status([attestation("a", 1n, "Mismatch"), attestation("b", 2n, "Mismatch")])).toBe("Mismatch")
  })

  it("judges each source separately, and one Verified source settles the contract", () => {
    const all = [
      attestation("a", 1n, "FullMatch"),
      attestation("b", 2n, "FullMatch"),
      attestation("c", 3n, "FullMatch"),
      attestation("a", 1n, "Mismatch", TAMPERED),
      attestation("evil", 4n, "FullMatch", TAMPERED),
    ]
    const overall = computeVerdict(all, world(), policy)
    expect(overall.status).toBe("Verified")
    expect(overall.sourceHash).toBe(TRUE_SOURCE)
    expect(overall.bySource.map((group) => [group.sourceHash, group.status])).toEqual([
      [TRUE_SOURCE, "Verified"],
      [TAMPERED, "Disputed"],
    ])
    expect(status(all, world(), TAMPERED)).toBe("Disputed")
    expect(status(all, world(), `0x${"dd".repeat(32)}`)).toBe("Unverified")
  })

  it("without a Verified source, any Disputed source makes the contract Disputed", () => {
    const all = [attestation("a", 1n, "FullMatch"), attestation("b", 2n, "Mismatch", TAMPERED), attestation("evil", 4n, "FullMatch", TAMPERED)]
    expect(status(all)).toBe("Disputed")
  })

  it("counts distinct accounts, not attestations", () => {
    // The same account can hold two agents; it is still one account.
    const facts = world()
    facts.set(agentKey(REGISTRY, 9n), good("a"))
    expect(status([attestation("a", 1n, "FullMatch"), attestation("a", 9n, "FullMatch")], facts)).toBe("WeaklyVerified")
  })

  describe("an attestation does not count when", () => {
    const pair = (verdictOfB: Attestation["verdict"] = "FullMatch") => [attestation("a", 1n, "FullMatch"), attestation("b", 2n, verdictOfB)]
    const reasonsOfB = (facts: Facts, policyOverride: Partial<Policy> = {}) =>
      computeVerdict(pair(), facts, { ...policy, ...policyOverride }).bySource[0]?.attestations[1]?.excludedBecause

    it("(a) the attester does not own the agent it names", () => {
      expect(status(pair(), world({ b: { agent: { owner: "someone else", status: "Active" } } }))).toBe("WeaklyVerified")
      expect(reasonsOfB(world({ b: { agent: { owner: "x", status: "Active" } } }))).toContain("the attester does not own the agent it names")
    })

    it("(b) the agent is revoked", () => {
      expect(status(pair(), world({ b: { agent: { owner: "b", status: "Revoked" } } }))).toBe("WeaklyVerified")
    })

    it("(c) the agent's badge is not valid", () => {
      expect(status(pair(), world({ b: { badgeValid: false } }))).toBe("WeaklyVerified")
    })

    it("(d) the owner's credential has expired", () => {
      const facts = world({ b: { ownerCredentials: [{ identityProvider: 0, validTo: "202611" }] } })
      expect(status(pair(), facts)).toBe("WeaklyVerified")
      expect(status(pair(), world({ b: { ownerCredentials: [{ identityProvider: 0, validTo: "202612" }] } }))).toBe("Verified")
    })

    it("(d) the owner's credential is from an identity provider the reader does not trust", () => {
      expect(reasonsOfB(world({ b: { ownerCredentials: [{ identityProvider: 3, validTo: "203612" }] } }), { trustedIdentityProviders: [0] })).toEqual([
        "the owner has no valid credential from a trusted identity provider",
      ])
      expect(reasonsOfB(world(), { trustedIdentityProviders: [0] })).toEqual([])
    })

    it("(e) the agent registry is not trusted", () => {
      const untrusted = { ...attestation("b", 2n, "FullMatch"), agentRegistry: ELSEWHERE }
      expect(status([attestation("a", 1n, "FullMatch"), untrusted])).toBe("WeaklyVerified")
    })

    it("the agent does not exist", () => {
      const facts = world()
      facts.set(agentKey(REGISTRY, 2n), { agent: null, badgeValid: false, ownerCredentials: [] })
      expect(status(pair(), facts)).toBe("WeaklyVerified")
      expect(status(pair(), new Map())).toBe("Unverified")
    })

    it("— and an excluded mismatch cannot dispute anything", () => {
      expect(status(pair("Mismatch"), world({ b: { badgeValid: false } }))).toBe("WeaklyVerified")
      expect(status(pair("Mismatch"))).toBe("Disputed")
    })
  })
})

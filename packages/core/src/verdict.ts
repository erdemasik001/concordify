// Turns the attestations recorded about one deployed code into a verdict a reader can act on.
//
// A pure function: every fact about the attesters (who owns which agent, badges, identity
// credentials) is looked up beforehand by `gatherFacts` and passed in. If any lookup failed, the
// caller must not call this at all; see `checkContract`.
import type { Attestation, Hash, InstanceRef } from "./registry"

export type VerdictStatus = "Verified" | "WeaklyVerified" | "Disputed" | "Mismatch" | "Unverified"

/** What the reader trusts. */
export type Policy = {
  /** Agent registries whose agents may count. */
  trustedRegistries: InstanceRef[]
  /** Identity providers whose credentials count. `undefined` means any provider on the network. */
  trustedIdentityProviders?: number[]
  /** When the check is made; credentials must be valid at this time. */
  now: Date
}

/** What the chain and the badge service say about one agent and its owner. */
export type AgentFacts = {
  /** `null` if no agent exists for this token id. */
  agent: { owner: string; status: "Active" | "Revoked" } | null
  /** Whether this agent's Verified by Concordium badge is valid. */
  badgeValid: boolean
  /** The identity credentials of the agent's owner account. */
  ownerCredentials: { identityProvider: number; validTo: string }[]
}

/** Facts per agent, keyed by `agentKey`. */
export type Facts = Map<string, AgentFacts>

export const agentKey = (registry: InstanceRef, tokenId: bigint) => `${registry.index},${registry.subindex}#${tokenId}`

export type JudgedAttestation = Attestation & {
  /** Whether it counts toward the verdict. */
  counts: boolean
  /** Why it does not count; empty when it does. */
  excludedBecause: string[]
}

export type SourceVerdict = {
  sourceHash: Hash
  status: VerdictStatus
  /** Distinct accounts whose counted attestations say the source is the deployed code. */
  matchedBy: string[]
  /** Distinct accounts whose counted attestations say it is not. */
  mismatchedBy: string[]
  attestations: JudgedAttestation[]
}

export type ContractVerdict = {
  status: VerdictStatus
  /** The source the overall status comes from, if any. */
  sourceHash?: Hash
  bySource: SourceVerdict[]
}

const sameRef = (a: InstanceRef, b: InstanceRef) => a.index === b.index && a.subindex === b.subindex

/** `YYYYMM` of a date, the format credential policies use. */
const yearMonth = (date: Date) => `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}`

/** Every reason this attestation does not count, by the rules (a) to (e). */
export function exclusions(attestation: Attestation, facts: Facts, policy: Policy): string[] {
  if (!policy.trustedRegistries.some((registry) => sameRef(registry, attestation.agentRegistry))) {
    return ["its agent registry is not trusted"] // (e); nothing else can be looked up
  }
  const known = facts.get(agentKey(attestation.agentRegistry, attestation.agentTokenId))
  if (known === undefined || known.agent === null) return ["its agent does not exist"]
  const reasons: string[] = []
  if (known.agent.owner !== attestation.attester) reasons.push("the attester does not own the agent it names") // (a)
  if (known.agent.status !== "Active") reasons.push("the agent is not active") // (b)
  if (!known.badgeValid) reasons.push("the agent's badge is not valid") // (c)
  const now = yearMonth(policy.now)
  const credential = known.ownerCredentials.some(
    (c) =>
      c.validTo >= now &&
      (policy.trustedIdentityProviders === undefined || policy.trustedIdentityProviders.includes(c.identityProvider)),
  )
  if (!credential) reasons.push("the owner has no valid credential from a trusted identity provider") // (d)
  return reasons
}

const isMatch = (attestation: Attestation) => attestation.verdict === "FullMatch" || attestation.verdict === "PartialMatch"
const isMismatch = (attestation: Attestation) => attestation.verdict === "Mismatch"

function statusOf(matches: number, mismatches: number): VerdictStatus {
  if (matches >= 1 && mismatches >= 1) return "Disputed"
  if (matches >= 2) return "Verified"
  if (matches === 1) return "WeaklyVerified"
  if (mismatches >= 1) return "Mismatch"
  return "Unverified"
}

/** Without a chosen source, the overall status is the first of these that any source reaches. */
const PRECEDENCE: VerdictStatus[] = ["Verified", "Disputed", "WeaklyVerified", "Mismatch", "Unverified"]

/**
 * The verdict on the code the attestations are about, for one source if `sourceHash` is given, or
 * else across all sources. Attestations are counted per distinct attester account: an account that
 * attested twice (to different sources, say) never counts twice within one source.
 *
 * - `Verified`: at least two distinct accounts say the source matches, and none says it does not.
 * - `Disputed`: for the same source, some say it matches and some say it does not.
 * - `WeaklyVerified`: exactly one says it matches, and none says it does not.
 * - `Mismatch`: only "does not match".
 * - `Unverified`: nothing that counts.
 *
 * Across sources, one source being `Verified` is enough: another source failing to match the code
 * does not contradict it. Otherwise any `Disputed` source makes the whole `Disputed`.
 */
export function computeVerdict(
  attestations: Attestation[],
  facts: Facts,
  policy: Policy,
  sourceHash?: Hash,
): ContractVerdict {
  const groups = new Map<Hash, JudgedAttestation[]>()
  for (const attestation of attestations) {
    if (sourceHash !== undefined && attestation.sourceHash !== sourceHash) continue
    const excludedBecause = exclusions(attestation, facts, policy)
    const judged = { ...attestation, counts: excludedBecause.length === 0, excludedBecause }
    groups.set(attestation.sourceHash, [...(groups.get(attestation.sourceHash) ?? []), judged])
  }

  const bySource: SourceVerdict[] = [...groups].map(([hash, judged]) => {
    const counted = judged.filter((attestation) => attestation.counts)
    const matchedBy = [...new Set(counted.filter(isMatch).map((a) => a.attester))]
    const mismatchedBy = [...new Set(counted.filter(isMismatch).map((a) => a.attester))]
    return { sourceHash: hash, status: statusOf(matchedBy.length, mismatchedBy.length), matchedBy, mismatchedBy, attestations: judged }
  })

  if (sourceHash !== undefined) {
    return { status: bySource[0]?.status ?? "Unverified", sourceHash, bySource }
  }
  for (const status of PRECEDENCE) {
    const found = bySource.find((group) => group.status === status)
    if (found !== undefined) return { status, sourceHash: found.sourceHash, bySource }
  }
  return { status: "Unverified", bySource }
}

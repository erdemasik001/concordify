// "Is this contract's code what its source claims?" end to end: read the deployed code, read the
// attestations about it, look up every attester, and compute the verdict.
//
// Fails closed. If any read fails (the EVM chain, the registry, the Agent Registry, the badge
// service, an account's credentials), the answer is Unverified with `answered: false`, never a
// verdict computed from partial facts. A skipped lookup could hide a mismatch, and a hidden
// mismatch could turn Disputed into Verified.
import { AccountAddress } from "@concordium/web-sdk"
import type { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs"
import { type AgentRecord, checkAccountBadges, type RegistryMcp } from "./agents"
import type { Attestation, Hash, InstanceRef } from "./registry"
import { type AgentFacts, agentKey, type ContractVerdict, computeVerdict, type Facts, type Policy } from "./verdict"

export type FactSources = {
  agentOf(registry: InstanceRef, tokenId: bigint): Promise<{ owner: string; status: "Active" | "Revoked" } | null>
  /** Token ids of the account's agents whose badge is valid. */
  validBadgeTokens(account: string): Promise<Set<bigint>>
  credentials(account: string): Promise<{ identityProvider: number; validTo: string }[]>
}

/** Looks up every agent the attestations name in a trusted registry. Throws if any lookup fails. */
export async function gatherFacts(attestations: Attestation[], sources: FactSources, policy: Policy): Promise<Facts> {
  const trusted = (registry: InstanceRef) =>
    policy.trustedRegistries.some((r) => r.index === registry.index && r.subindex === registry.subindex)
  const agents = new Map<string, { registry: InstanceRef; tokenId: bigint }>()
  for (const attestation of attestations) {
    if (trusted(attestation.agentRegistry)) {
      agents.set(agentKey(attestation.agentRegistry, attestation.agentTokenId), {
        registry: attestation.agentRegistry,
        tokenId: attestation.agentTokenId,
      })
    }
  }
  const records = await Promise.all(
    [...agents].map(async ([key, { registry, tokenId }]) => [key, tokenId, await sources.agentOf(registry, tokenId)] as const),
  )
  const owners = [...new Set(records.flatMap(([, , agent]) => (agent === null ? [] : [agent.owner])))]
  const ownerFacts = new Map(
    await Promise.all(
      owners.map(async (owner) => {
        const [badges, credentials] = await Promise.all([sources.validBadgeTokens(owner), sources.credentials(owner)])
        return [owner, { badges, credentials }] as const
      }),
    ),
  )
  const facts: Facts = new Map()
  for (const [key, tokenId, agent] of records) {
    const owner = agent === null ? undefined : ownerFacts.get(agent.owner)
    const entry: AgentFacts = {
      agent,
      badgeValid: owner?.badges.has(tokenId) ?? false,
      ownerCredentials: owner?.credentials ?? [],
    }
    facts.set(key, entry)
  }
  return facts
}

/** The fact sources Concordify uses on testnet: the registry's MCP server, its badge API, and gRPC. */
export function testnetFactSources(grpc: ConcordiumGRPCNodeClient, mcp: RegistryMcp, agentRegistry: InstanceRef): FactSources {
  return {
    async agentOf(registry, tokenId) {
      if (registry.index !== agentRegistry.index || registry.subindex !== agentRegistry.subindex) {
        throw new Error(`No lookup is configured for agent registry <${registry.index},${registry.subindex}>.`)
      }
      const record = await mcp.call<AgentRecord | null>("agent_of", { token_id: tokenId.toString() })
      return record === null ? null : { owner: record.owner_account, status: record.status }
    },
    async validBadgeTokens(account) {
      const { agents } = await checkAccountBadges(account)
      return new Set(agents.filter((agent) => agent.badge_valid === true).map((agent) => BigInt(agent.token_id)))
    },
    async credentials(account) {
      const info = await grpc.getAccountInfo(AccountAddress.fromBase58(account))
      return Object.values(info.accountCredentials).map((credential) => {
        const contents = credential.value.contents as { ipIdentity: number; policy: { validTo: string } }
        return { identityProvider: contents.ipIdentity, validTo: contents.policy.validTo }
      })
    },
  }
}

export type CheckDependencies = {
  /** keccak256 of the code deployed at the address. */
  codeHash(target: { targetChain: string; address: string }): Promise<Hash>
  attestationsFor(target: { targetChain: string; address: string; codeHash: Hash }): Promise<Attestation[]>
  facts: FactSources
}

export type CheckResult =
  | ({ answered: true; codeHash: Hash; attestationCount: number } & ContractVerdict)
  | { answered: false; status: "Unverified"; error: string }

export async function checkContract(
  deps: CheckDependencies,
  target: { targetChain: string; address: string },
  policy: Policy,
  sourceHash?: Hash,
): Promise<CheckResult> {
  try {
    const codeHash = await deps.codeHash(target)
    const attestations = await deps.attestationsFor({ ...target, codeHash })
    const facts = await gatherFacts(attestations, deps.facts, policy)
    return { answered: true, codeHash, attestationCount: attestations.length, ...computeVerdict(attestations, facts, policy, sourceHash) }
  } catch (error) {
    return { answered: false, status: "Unverified", error: error instanceof Error ? error.message : String(error) }
  }
}

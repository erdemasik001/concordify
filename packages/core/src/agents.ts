// Concordium's Agent Registry (CIS-8004) and its Verified by Concordium badges, as Concordify uses
// them: through the registry's MCP server for building transactions, and its REST API for badges.
//
// Every call names the network. The MCP server defaults to mainnet and its indexer to devnet.
import {
  type BlockItemSummary,
  CcdAmount,
  ContractAddress,
  ContractEvent,
  Energy,
  getSummaryContractUpdateLogs,
  isKnown,
  Parameter,
  ReceiveName,
  Transaction,
} from "@concordium/web-sdk"
import type { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { submit, type Wallet } from "./chain"

export const NETWORK = "testnet"
/** The CIS-8004 Agent Registry on testnet, confirmed by `pnpm spike`. */
export const AGENT_REGISTRY = { index: 12802n, subindex: 0n }
export const REGISTRY_MCP_URL = "https://agent-registry-mcp.concordium.com/mcp"
export const REGISTRY_REST_URL = "https://agent-registry-mcp.concordium.com"

export class AgentRegistryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AgentRegistryError"
  }
}

/** A connection to the registry's MCP server that always names testnet. */
export type RegistryMcp = {
  call<T = unknown>(tool: string, args?: Record<string, unknown>): Promise<T>
  close(): Promise<void>
}

export async function connectRegistryMcp(url = process.env.AGENT_REGISTRY_MCP_URL ?? REGISTRY_MCP_URL): Promise<RegistryMcp> {
  const client = new Client({ name: "concordify", version: "0.1.0" })
  await client.connect(new StreamableHTTPClientTransport(new URL(url)))
  return {
    async call<T>(tool: string, args: Record<string, unknown> = {}): Promise<T> {
      const result = await client.callTool({ name: tool, arguments: { ...args, network: NETWORK } })
      const text = (result.content as { type: string; text?: string }[])
        .filter((part) => part.type === "text")
        .map((part) => part.text ?? "")
        .join("\n")
      if (result.isError) throw new AgentRegistryError(`${tool}: ${text}`)
      try {
        return JSON.parse(text) as T
      } catch {
        return text as T
      }
    },
    close: () => client.close(),
  }
}

/** What `build_*` tools return: a contract update to sign and send. */
export type BuiltUpdate = {
  network: string
  contract_address: { index: number; subindex: number }
  receive_name: string
  parameter_hex: string
  suggested_energy: number
}

/** An agent record as `agent_of` returns it. */
export type AgentRecord = {
  token_id: string
  token_id_u64: number
  token_address: string
  owner_account: string
  agent_uri?: string | null
  metadata_hash_hex?: string | null
  status: "Active" | "Revoked"
}

/** One agent in a badge check of an account. */
export type BadgeResult = {
  token_id: number
  token_address: string
  agent_uri?: string | null
  badge_valid: boolean
  issues?: { severity: string; field: string; message: string }[]
}

export type AccountBadges = { account: string; agent_count: number; agents: BadgeResult[] }

/** The badge service could not be asked. Callers must treat this as "not verified". */
export class BadgeServiceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BadgeServiceError"
  }
}

/**
 * Asks the badge service about every agent an account owns.
 *
 * @throws {BadgeServiceError} If the service does not answer, or answers about another network or
 *   account. A caller must never read that as a valid badge.
 */
export async function checkAccountBadges(
  account: string,
  { baseUrl = REGISTRY_REST_URL, fetchImpl = fetch, timeoutMs = 15_000 } = {},
): Promise<AccountBadges> {
  const url = `${baseUrl}/v1/check-badge/${encodeURIComponent(account)}?network=${NETWORK}`
  let response: Response
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    throw new BadgeServiceError(`The badge service did not answer: ${error instanceof Error ? error.message : error}`)
  }
  if (!response.ok) throw new BadgeServiceError(`The badge service answered HTTP ${response.status}.`)
  const body = (await response.json().catch(() => undefined)) as
    | (Partial<AccountBadges> & { network?: string })
    | undefined
  if (body?.network !== NETWORK || body.account !== account || !Array.isArray(body.agents)) {
    throw new BadgeServiceError("The badge service's answer is not about this testnet account.")
  }
  return { account, agent_count: body.agent_count ?? body.agents.length, agents: body.agents }
}

/** The account's agents whose badge is valid right now. */
export async function validBadges(account: string, options?: Parameters<typeof checkAccountBadges>[1]) {
  return (await checkAccountBadges(account, options)).agents.filter((agent) => agent.badge_valid === true)
}

/**
 * Signs and sends a contract update that a registry `build_*` tool prepared.
 *
 * @throws {AgentRegistryError} If the update is for another network.
 * @throws {TransactionRejectedError} If the chain rejects it.
 */
export async function sendBuiltUpdate(grpc: ConcordiumGRPCNodeClient, wallet: Wallet, built: BuiltUpdate) {
  if (built.network !== NETWORK) throw new AgentRegistryError(`The update is for ${built.network}, not ${NETWORK}.`)
  return submit(grpc, wallet, (metadata) =>
    Transaction.updateContract(
      {
        amount: CcdAmount.zero(),
        address: ContractAddress.create(built.contract_address.index, built.contract_address.subindex),
        receiveName: ReceiveName.fromString(built.receive_name),
        message: Parameter.fromHexString(built.parameter_hex),
      },
      Energy.create(built.suggested_energy),
    )
      .addMetadata(metadata)
      .build(),
  )
}

/**
 * The token ids that CIS-2 `Mint` events in a transaction outcome created, read as the u64 that
 * CIS-8004 uses. Event layout (CIS-2): tag 254, token id (u8 length + bytes), amount (LEB128),
 * owner (address).
 */
export function mintedTokenIds(summary: BlockItemSummary): bigint[] {
  const ids: bigint[] = []
  for (const log of getSummaryContractUpdateLogs(summary)) {
    if (!isKnown(log)) continue
    for (const event of log.events) {
      const bytes = Uint8Array.from(ContractEvent.toBuffer(event))
      if (bytes[0] !== 254) continue
      const length = bytes[1] ?? 0
      if (length !== 8 || bytes.length < 2 + length) continue
      ids.push(Buffer.from(bytes.subarray(2, 10)).readBigUInt64LE())
    }
  }
  return ids
}

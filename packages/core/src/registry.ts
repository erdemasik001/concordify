// Reads from and writes to the Concordify attestation registry contract.
//
// Parameters and return values are converted with the contract's own schema, which every reader
// can fetch from the chain: it is embedded in the deployed module.
import {
  AccountAddress,
  CcdAmount,
  ContractAddress,
  ContractName,
  deserializeReceiveReturnValue,
  Energy,
  EntrypointName,
  getSummaryContractUpdateLogs,
  isKnown,
  type Parameter,
  ReceiveName,
  ReturnValue,
  serializeUpdateContractParameters,
  Transaction,
} from "@concordium/web-sdk"
import type { ConcordiumGRPCNodeClient } from "@concordium/web-sdk/nodejs"
import { submit, type Wallet } from "./chain"

export const CONTRACT_NAME = "attestation_registry"
/** Most attestations one view call returns; the contract's `MAX_PAGE_SIZE`. */
export const PAGE_SIZE = 50

export const VERDICTS = ["FullMatch", "PartialMatch", "Mismatch", "Error"] as const
export type AttestedVerdict = (typeof VERDICTS)[number]

export type InstanceRef = { index: bigint; subindex: bigint }
/** `0x` followed by 64 lowercase hex characters. */
export type Hash = `0x${string}`

export type AttestInput = {
  /** CAIP-2 id of the chain the contract is on, e.g. `eip155:11155111`. */
  targetChain: string
  /** The contract's address. EVM addresses are lowercased before they are written or queried. */
  address: string
  codeHash: Hash
  sourceHash: Hash
  verdict: AttestedVerdict
  agentRegistry: InstanceRef
  agentTokenId: bigint
  evidenceUri: string
  compiler: string
}

export type Attestation = AttestInput & {
  id: bigint
  /** Base58 address of the account that signed the attestation. */
  attester: string
  /** Block time at which the registry recorded it. */
  timestamp: Date
}

export type RegistryConfig = { admin: string; agentRegistry: InstanceRef; attestationCount: bigint }

/** A registry instance together with the schema of the module it runs. */
export type Registry = { instance: InstanceRef; schema: ArrayBuffer }

export class RegistryError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RegistryError"
  }
}

const contract = ContractName.fromString(CONTRACT_NAME)
const HASH = /^0x[0-9a-f]{64}$/

/** EVM addresses have one canonical spelling in the registry: lowercase. Others pass unchanged. */
export function canonicalAddress(targetChain: string, address: string): string {
  return targetChain.startsWith("eip155:") ? address.toLowerCase() : address
}

function hashBytes(hash: string, field: string): number[] {
  if (!HASH.test(hash)) throw new RegistryError(`${field} must be 0x followed by 64 lowercase hex characters.`)
  return [...Buffer.from(hash.slice(2), "hex")]
}

/** The schema decoder returns each byte as a bigint. */
const toHash = (bytes: (number | bigint)[]): Hash => `0x${Buffer.from(bytes.map(Number)).toString("hex")}`
const toRef = (value: { index: number | bigint; subindex: number | bigint }): InstanceRef => ({
  index: BigInt(value.index),
  subindex: BigInt(value.subindex),
})
const refJson = (ref: InstanceRef) => ({ index: Number(ref.index), subindex: Number(ref.subindex) })

function encode(schema: ArrayBuffer, entrypoint: string, value: unknown): Parameter.Type {
  return serializeUpdateContractParameters(contract, EntrypointName.fromString(entrypoint), value, schema, undefined, true)
}

/** The `attest` parameter, as the contract expects it. Exported so its bytes can be tested. */
export function encodeAttest(schema: ArrayBuffer, input: AttestInput): Parameter.Type {
  if (!VERDICTS.includes(input.verdict)) throw new RegistryError(`Unknown verdict "${input.verdict}".`)
  return encode(schema, "attest", {
    target_chain: input.targetChain,
    address: canonicalAddress(input.targetChain, input.address),
    code_hash: hashBytes(input.codeHash, "codeHash"),
    source_hash: hashBytes(input.sourceHash, "sourceHash"),
    verdict: { [input.verdict]: [] },
    agent_registry: refJson(input.agentRegistry),
    agent_token_id: Number(input.agentTokenId),
    evidence_uri: input.evidenceUri,
    compiler: input.compiler,
  })
}

// `raw` is shaped by the contract schema at run time.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toAttestation(raw: any): Attestation {
  return {
    id: BigInt(raw.id),
    targetChain: raw.target_chain,
    address: raw.address,
    codeHash: toHash(raw.code_hash),
    sourceHash: toHash(raw.source_hash),
    verdict: Object.keys(raw.verdict)[0] as AttestedVerdict,
    agentRegistry: toRef(raw.agent_registry),
    agentTokenId: BigInt(raw.agent_token_id),
    evidenceUri: raw.evidence_uri,
    compiler: raw.compiler,
    attester: raw.attester,
    timestamp: new Date(raw.timestamp),
  }
}

/**
 * Opens a registry instance: checks that it is an attestation registry and fetches its schema.
 *
 * @throws {RegistryError} If the instance is another contract or its module embeds no schema.
 */
export async function openRegistry(grpc: ConcordiumGRPCNodeClient, instance: InstanceRef): Promise<Registry> {
  const info = await grpc.getInstanceInfo(ContractAddress.create(instance.index, instance.subindex))
  const name = ContractName.fromInitName(info.name).value
  if (name !== CONTRACT_NAME) {
    throw new RegistryError(`<${instance.index},${instance.subindex}> is "${name}", not an attestation registry.`)
  }
  const schema = await grpc.getEmbeddedSchema(info.sourceModule)
  if (schema === undefined) throw new RegistryError("The registry's module has no embedded schema.")
  return { instance, schema: schema.buffer }
}

async function view(grpc: ConcordiumGRPCNodeClient, registry: Registry, entrypoint: string, value?: unknown) {
  const result = await grpc.invokeContract({
    contract: ContractAddress.create(registry.instance.index, registry.instance.subindex),
    method: ReceiveName.create(contract, EntrypointName.fromString(entrypoint)),
    ...(value !== undefined && { parameter: encode(registry.schema, entrypoint, value) }),
    energy: Energy.create(1_000_000),
  })
  if (result.tag !== "success" || result.returnValue === undefined) {
    throw new RegistryError(`The registry rejected the "${entrypoint}" query.`)
  }
  const bytes = Uint8Array.from(ReturnValue.toBuffer(result.returnValue)).buffer
  return deserializeReceiveReturnValue(bytes, registry.schema, contract, EntrypointName.fromString(entrypoint), undefined, true)
}

export async function readConfig(grpc: ConcordiumGRPCNodeClient, registry: Registry): Promise<RegistryConfig> {
  const raw = await view(grpc, registry, "config")
  return {
    admin: raw.admin,
    agentRegistry: toRef(raw.agent_registry),
    attestationCount: BigInt(raw.attestation_count),
  }
}

/** Reads every page of a paginated view. */
async function allPages(
  grpc: ConcordiumGRPCNodeClient,
  registry: Registry,
  entrypoint: string,
  query: Record<string, unknown>,
): Promise<Attestation[]> {
  const found: Attestation[] = []
  for (;;) {
    const page = await view(grpc, registry, entrypoint, { ...query, offset: found.length, limit: PAGE_SIZE })
    found.push(...(page.attestations as unknown[]).map(toAttestation))
    if (page.attestations.length === 0 || found.length >= Number(page.total)) return found
  }
}

/** One attestation by its id, or `undefined` if the log is not that long. */
export async function readAttestation(
  grpc: ConcordiumGRPCNodeClient,
  registry: Registry,
  id: bigint,
): Promise<Attestation | undefined> {
  const raw = await view(grpc, registry, "getAttestation", Number(id))
  const some = (raw as { Some?: unknown[] }).Some
  return some?.[0] === undefined ? undefined : toAttestation(some[0])
}

/** Every attestation about one deployed code at one address, oldest first. */
export function attestationsFor(
  grpc: ConcordiumGRPCNodeClient,
  registry: Registry,
  target: { targetChain: string; address: string; codeHash: Hash },
): Promise<Attestation[]> {
  return allPages(grpc, registry, "attestationsFor", {
    target_chain: target.targetChain,
    address: canonicalAddress(target.targetChain, target.address),
    code_hash: hashBytes(target.codeHash, "codeHash"),
  })
}

/** Every attestation made in the name of one agent, oldest first. */
export function attestationsByAgent(
  grpc: ConcordiumGRPCNodeClient,
  registry: Registry,
  agent: { agentRegistry: InstanceRef; agentTokenId: bigint },
): Promise<Attestation[]> {
  return allPages(grpc, registry, "attestationsByAgent", {
    agent_registry: refJson(agent.agentRegistry),
    agent_token_id: Number(agent.agentTokenId),
  })
}

/**
 * Writes an attestation under the wallet's account and waits for it to be finalized.
 *
 * @returns The transaction hash and the id the registry gave the attestation.
 * @throws {TransactionRejectedError} If the registry rejected it, e.g. as already attested.
 */
export async function attest(
  grpc: ConcordiumGRPCNodeClient,
  registry: Registry,
  wallet: Wallet,
  input: AttestInput,
): Promise<{ hash: string; id: bigint }> {
  const { hash, summary } = await submit(grpc, wallet, (metadata) =>
    Transaction.updateContract(
      {
        amount: CcdAmount.zero(),
        address: ContractAddress.create(registry.instance.index, registry.instance.subindex),
        receiveName: ReceiveName.create(contract, EntrypointName.fromString("attest")),
        message: encodeAttest(registry.schema, input),
      },
      Energy.create(30_000),
    )
      .addMetadata(metadata)
      .build(),
  )
  for (const log of getSummaryContractUpdateLogs(summary)) {
    if (!isKnown(log)) continue
    for (const event of log.events) {
      const decoded = decodeEvent(Uint8Array.from(event.buffer))
      if (decoded?.type === "Attested") return { hash, id: decoded.id }
    }
  }
  throw new RegistryError(`Transaction ${hash} finalized without an Attested event.`)
}

export type RegistryEvent =
  | {
      type: "Attested"
      id: bigint
      targetChain: string
      address: string
      codeHash: Hash
      sourceHash: Hash
      verdict: AttestedVerdict
      agentRegistry: InstanceRef
      agentTokenId: bigint
      attester: string
    }
  | { type: "AgentRegistryUpdated"; agentRegistry: InstanceRef }

/** Decodes an event the registry logged, or `undefined` if the bytes are not one of its events. */
export function decodeEvent(bytes: Uint8Array): RegistryEvent | undefined {
  const tag = bytes[0]
  const reader = new Reader(bytes.subarray(1))
  try {
    if (tag === 0) {
      return {
        type: "Attested",
        id: reader.u64(),
        targetChain: reader.text(),
        address: reader.text(),
        codeHash: reader.hash(),
        sourceHash: reader.hash(),
        verdict: VERDICTS[reader.u8()] ?? fail(),
        agentRegistry: { index: reader.u64(), subindex: reader.u64() },
        agentTokenId: reader.u64(),
        attester: AccountAddress.fromBuffer(Uint8Array.from(reader.take(32)).buffer).address,
      }
    }
    if (tag === 1) return { type: "AgentRegistryUpdated", agentRegistry: { index: reader.u64(), subindex: reader.u64() } }
  } catch {
    return undefined
  }
  return undefined
}

const fail = (): never => {
  throw new RegistryError("Unexpected event bytes.")
}

/** Reads the contract's little-endian event layout, which the contract's tests pin byte by byte. */
class Reader {
  private offset = 0
  constructor(private readonly bytes: Uint8Array) {}
  take(length: number): Uint8Array {
    if (this.offset + length > this.bytes.length) fail()
    this.offset += length
    return this.bytes.subarray(this.offset - length, this.offset)
  }
  u8 = () => this.take(1)[0] ?? fail()
  u64 = () => Buffer.from(this.take(8)).readBigUInt64LE()
  text = () => new TextDecoder("utf-8", { fatal: true }).decode(this.take(Buffer.from(this.take(4)).readUInt32LE()))
  hash = (): Hash => `0x${Buffer.from(this.take(32)).toString("hex")}`
}

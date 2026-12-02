// What a client may ask a verifier, checked before any money or compute is spent on it.
import type { SourceBundle } from "@concordify/engine"
import { type Address, isAddress } from "viem"

/** The chains a verifier reads code from. Testnet project: Sepolia only. */
export const SUPPORTED_CHAINS = { "eip155:11155111": 11155111n } as const
export type SupportedChain = keyof typeof SUPPORTED_CHAINS

export type VerifyRequest = {
  targetChain: SupportedChain
  chainId: bigint
  /** Lowercase, the registry's canonical spelling. */
  address: Address
  source: SourceBundle
}

export class BadRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "BadRequestError"
  }
}

const RELEASE = /^\d+\.\d+\.\d+\+commit\.[0-9a-f]{8}$/
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * Reads `{ chain_id, address, source }`. `chain_id` may be a CAIP-2 id (`eip155:11155111`) or the
 * bare EVM chain id, as a number or a string.
 *
 * @throws {BadRequestError} Naming the first thing that is wrong.
 */
export function parseVerifyRequest(body: unknown): VerifyRequest {
  if (!isObject(body)) throw new BadRequestError("The body must be a JSON object.")
  const raw = body.chain_id
  const targetChain = (typeof raw === "number" || (typeof raw === "string" && /^\d+$/.test(raw)) ? `eip155:${raw}` : raw) as string
  if (!(targetChain in SUPPORTED_CHAINS)) {
    throw new BadRequestError(`chain_id must be one of: ${Object.keys(SUPPORTED_CHAINS).join(", ")}.`)
  }
  if (typeof body.address !== "string" || !isAddress(body.address, { strict: false })) {
    throw new BadRequestError("address must be a 20-byte hex address.")
  }
  const source = body.source
  if (!isObject(source)) throw new BadRequestError("source must be a source bundle object.")
  if (typeof source.compilerVersion !== "string" || !RELEASE.test(source.compilerVersion)) {
    throw new BadRequestError("source.compilerVersion must be a full solc version such as 0.8.17+commit.8df45f5f.")
  }
  if (typeof source.contract !== "string" || !/^.+:[A-Za-z_$][A-Za-z0-9_$]*$/.test(source.contract)) {
    throw new BadRequestError("source.contract must look like path/File.sol:ContractName.")
  }
  const input = source.input
  if (!isObject(input) || input.language !== "Solidity" || !isObject(input.sources)) {
    throw new BadRequestError("source.input must be solc standard JSON input for Solidity.")
  }
  for (const [file, entry] of Object.entries(input.sources)) {
    if (!isObject(entry) || typeof entry.content !== "string") {
      throw new BadRequestError(`source.input.sources["${file}"] must have inline content.`)
    }
  }
  const chain = targetChain as SupportedChain
  return {
    targetChain: chain,
    chainId: SUPPORTED_CHAINS[chain],
    address: body.address.toLowerCase() as Address,
    source: source as unknown as SourceBundle,
  }
}

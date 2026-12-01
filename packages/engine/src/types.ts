// The types the engine works with. Written for Concordify: in Arkify the engine imported these from
// its core package, which is not part of this repository.
import type { Address, Hex } from "viem"

/** The EVM chains the engine reads deployed bytecode from, with a default public endpoint each. */
export const EVM_CHAINS = {
  "11155111": { name: "Sepolia", rpc: "https://ethereum-sepolia-rpc.publicnode.com" },
  "1": { name: "Ethereum", rpc: "https://ethereum-rpc.publicnode.com" },
} as const

/** A contract on an EVM chain. */
export type Target = { chainId: bigint; address: Address }

export const Verdict = {
  FullMatch: "full_match",
  PartialMatch: "partial_match",
  Mismatch: "mismatch",
  Error: "error",
} as const
export type Verdict = (typeof Verdict)[keyof typeof Verdict]

/** A solc standard-JSON input. Only the parts the engine reads are typed. */
export type SolcInput = {
  language: string
  sources: Record<string, { content?: string }>
  settings?: Record<string, unknown>
}

/** Everything needed to rebuild one contract. */
export type SourceBundle = {
  /** Full solc version, e.g. `0.8.24+commit.e11b9ed9`. */
  compilerVersion: string
  /** The contract to compare, as `path/File.sol:Name`. */
  contract: string
  input: SolcInput
}

/** How a verdict was reached; evidence that accompanies an attestation. */
export type AttestationDetails = {
  engine: string
  engineVersion: string
  durationMs: number
  /** keccak256 of the runtime bytecode the verifier compiled, unlinked library slots zeroed. */
  compiledCodeHash?: Hex
  /** Why the verdict is what it is, for `mismatch` and `error`. */
  message?: string
}

// The connection to Concordium testnet, and the one way this project sends transactions.
import {
  type AccountSigner,
  AccountAddress,
  type BlockItemSummary,
  getTransactionRejectReason,
  isKnown,
  isRejectTransaction,
  type SequenceNumber,
  Transaction,
  TransactionExpiry,
  TransactionHash,
} from "@concordium/web-sdk"
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs"

/** Genesis block of Concordium testnet. Its first 32 hex characters are the CAIP-2 reference. */
export const TESTNET_GENESIS = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796"
export const TESTNET_CAIP2 = `ccd:${TESTNET_GENESIS.slice(0, 32)}`
export const EXPLORER = "https://ccdexplorer.io/testnet"

export const explorerUrl = {
  transaction: (hash: string) => `${EXPLORER}/transaction/${hash}`,
  account: (address: string) => `${EXPLORER}/account/${address}`,
  instance: (index: bigint, subindex = 0n) => `${EXPLORER}/instance/${index}/${subindex}`,
  module: (reference: string) => `${EXPLORER}/module/${reference}`,
}

export class NotTestnetError extends Error {
  constructor(genesis: string) {
    super(`This project runs on Concordium testnet only, but the node's genesis block is ${genesis}.`)
    this.name = "NotTestnetError"
  }
}

/**
 * Connects to a Concordium node and refuses to return unless it is a testnet node.
 *
 * @throws {NotTestnetError} If the node is on any other network.
 */
export async function connectTestnet(
  env: Record<string, string | undefined> = process.env,
): Promise<ConcordiumGRPCNodeClient> {
  const host = env.CONCORDIUM_GRPC_HOST ?? "grpc.testnet.concordium.com"
  const port = Number(env.CONCORDIUM_GRPC_PORT ?? 20000)
  const grpc = new ConcordiumGRPCNodeClient(host, port, credentials.createSsl())
  const genesis = (await grpc.getConsensusStatus()).genesisBlock.toString()
  if (genesis !== TESTNET_GENESIS) throw new NotTestnetError(genesis)
  return grpc
}

/** An account that can sign: its address and its keys. The keys never leave this object. */
export type Wallet = { name: string; address: AccountAddress.Type; signer: AccountSigner }

/** The transaction was included in a finalized block but the chain rejected it. */
export class TransactionRejectedError extends Error {
  constructor(
    readonly hash: string,
    readonly reason: unknown,
  ) {
    super(`Transaction ${hash} was rejected: ${JSON.stringify(reason, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`)
    this.name = "TransactionRejectedError"
  }
}

/** Who sends a transaction and when: what `submit` fills in for the caller. */
export type Metadata = { sender: AccountAddress.Type; nonce: SequenceNumber.Type; expiry: TransactionExpiry.Type }

/**
 * Signs a transaction with the wallet, sends it, and waits until it is finalized.
 *
 * `build` receives the sender, nonce and expiry and returns the transaction ready to sign, e.g.
 * `(metadata) => Transaction.updateContract(payload, energy).addMetadata(metadata).build()`.
 *
 * @throws {TransactionRejectedError} If the chain finalized the transaction as rejected.
 */
export async function submit(
  grpc: ConcordiumGRPCNodeClient,
  wallet: Wallet,
  build: (metadata: Metadata) => Transaction.Signable,
): Promise<{ hash: string; summary: BlockItemSummary }> {
  const { nonce } = await grpc.getNextAccountNonce(wallet.address)
  const signable = build({ sender: wallet.address, nonce, expiry: TransactionExpiry.futureMinutes(10) })
  const finalized = await Transaction.signAndFinalize(signable, wallet.signer)
  const hash = TransactionHash.toHexString(await grpc.sendTransaction(finalized))
  const { summary } = await grpc.waitForTransactionFinalization(TransactionHash.fromHexString(hash))
  if (!isKnown(summary)) throw new Error(`Transaction ${hash} finalized with an outcome this SDK version cannot read.`)
  if (isRejectTransaction(summary)) throw new TransactionRejectedError(hash, getTransactionRejectReason(summary))
  return { hash, summary }
}

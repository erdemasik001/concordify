// Loads wallet exports from the secrets directory. Callers get an address and a signer; key
// material is never returned as data, printed, or put in an error message.
import { readdir, readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { AccountAddress, buildAccountSigner, parseWallet } from "@concordium/web-sdk"
import type { Wallet } from "./chain"

/** The accounts this project uses, by the file name of their wallet export. */
export const WALLET_NAMES = ["owner", "verifier-a", "verifier-b", "verifier-c", "evil", "requester", "sponsor"] as const
export type WalletName = (typeof WALLET_NAMES)[number]

export class WalletError extends Error {
  constructor(name: string, problem: string) {
    super(`Wallet "${name}": ${problem}`)
    this.name = "WalletError"
  }
}

export const secretsDir = (env: Record<string, string | undefined> = process.env) =>
  resolve(env.SECRETS_DIR ?? ".secrets")

/** Names of the wallet exports present in the secrets directory, without `.json`. Other keys kept
 * there, such as `<name>-eth.json`, are not Concordium wallets and are left out. */
export async function availableWallets(dir = secretsDir()): Promise<string[]> {
  const files = await readdir(dir).catch(() => [] as string[])
  return files
    .filter((file) => file.endsWith(".json") && !file.endsWith("-eth.json"))
    .map((file) => file.slice(0, -5))
    .sort()
}

/**
 * Loads `<name>.json`, a Concordium wallet export, from the secrets directory.
 *
 * @throws {WalletError} If the file is missing, is not a wallet export, or is not a testnet export.
 */
export async function loadWallet(name: string, dir = secretsDir()): Promise<Wallet> {
  const text = await readFile(join(dir, `${name}.json`), "utf8").catch(() => undefined)
  if (text === undefined) throw new WalletError(name, `no ${name}.json in the secrets directory`)
  let exported: ReturnType<typeof parseWallet>
  try {
    exported = parseWallet(text)
  } catch {
    // The parser's message could quote the file, so it is not passed on.
    throw new WalletError(name, "the file is not a Concordium wallet export")
  }
  if (exported.environment !== "testnet") {
    throw new WalletError(name, `the export is for "${exported.environment}", not testnet`)
  }
  return {
    name,
    address: AccountAddress.fromBase58(exported.value.address),
    signer: buildAccountSigner(exported),
  }
}

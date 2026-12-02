// Lists the wallets in the secrets directory: address, balance, and the identity provider behind
// each credential. Prints nothing secret.
//
//   pnpm wallets
import { CcdAmount } from "@concordium/web-sdk"
import { availableWallets, connectTestnet, explorerUrl, loadWallet, WALLET_NAMES } from "@concordify/core"

const grpc = await connectTestnet()
const present = await availableWallets()
if (present.length === 0) console.log("No wallet exports found. Put <name>.json files in .secrets/.")

for (const name of present) {
  try {
    const wallet = await loadWallet(name)
    const info = await grpc.getAccountInfo(wallet.address)
    const providers = Object.values(info.accountCredentials).map((credential) => credential.value.contents.ipIdentity)
    const ccd = CcdAmount.toCcd(info.accountAvailableBalance).toString()
    console.log(`${name.padEnd(11)} ${wallet.address.address}  ${ccd.padStart(12)} CCD  IdP ${providers.join(",")}`)
    console.log(`${"".padEnd(11)} ${explorerUrl.account(wallet.address.address)}`)
  } catch (error) {
    console.log(`${name.padEnd(11)} ${error instanceof Error ? error.message : "could not be loaded"}`)
  }
}

const missing = WALLET_NAMES.filter((name) => !present.includes(name))
if (missing.length > 0) console.log(`\nMissing: ${missing.join(", ")}`)

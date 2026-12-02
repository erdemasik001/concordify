// Asks a verifier to check a contract's source, paying over x402 when it asks for payment.
//
//   pnpm request -- [--verifier http://localhost:4101] [--wallet requester]
//                   [--address 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e] [--tamper] [--no-pay]
//
// The source comes from Sourcify. --tamper changes `owner == msg.sender` to `owner == tx.origin`.
// --no-pay sends the request without paying, to see the 402.
import { parseArgs } from "node:util"
import { fetchSourcifyBundle, loadWallet, tamperSource, TESTNET_CAIP2 } from "@concordify/core"
import { ExactConcordiumScheme } from "@x402/concordium/exact/client"
import { decodePaymentResponseHeader, type Network, wrapFetchWithPaymentFromConfig } from "@x402/fetch"

const { values } = parseArgs({
  options: {
    verifier: { type: "string", default: "http://localhost:4101" },
    wallet: { type: "string", default: "requester" },
    address: { type: "string", default: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e" },
    tamper: { type: "boolean", default: false },
    "no-pay": { type: "boolean", default: false },
    "max-ccd": { type: "string", default: "2" },
  },
})

const SEPOLIA = 11155111n
let source = await fetchSourcifyBundle(SEPOLIA, values.address)
if (values.tamper) source = tamperSource(source, "owner == msg.sender", "owner == tx.origin")
const body = JSON.stringify({ chain_id: `eip155:${SEPOLIA}`, address: values.address, source })

// The verifier's own account, from its status page: we only ever pay that account.
const status = (await (await fetch(values.verifier)).json()) as { account: string }
const wallet = await loadWallet(values.wallet)
console.log(`requester ${wallet.address.address} → verifier ${status.account}${values.tamper ? " (tampered source)" : ""}`)

const network = TESTNET_CAIP2 as Network
const pay = values["no-pay"]
  ? fetch
  : wrapFetchWithPaymentFromConfig(fetch, {
      schemes: [{ network, client: new ExactConcordiumScheme({ accountAddress: wallet.address, signer: wallet.signer }) }],
      spendControls: {
        allowedAssets: [{ network, asset: "CCD", maxAmountPerPayment: String(Number(values["max-ccd"]) * 1_000_000) }],
      },
      policies: [(_version, accepts) => accepts.filter((accept) => accept.payTo === status.account)],
    })

const started = Date.now()
const response = await pay(`${values.verifier}/verify`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body,
})
console.log(`HTTP ${response.status} after ${((Date.now() - started) / 1000).toFixed(1)} s`)
const settlement = response.headers.get("payment-response")
if (settlement !== null) {
  const paid = decodePaymentResponseHeader(settlement)
  console.log(`payment: ${paid.success ? "settled" : "not settled"} ${paid.transaction ?? ""}`)
  if (paid.transaction) console.log(`  https://ccdexplorer.io/testnet/transaction/${paid.transaction}`)
}
const required = response.headers.get("payment-required")
if (required !== null) {
  const decoded = JSON.parse(Buffer.from(required, "base64").toString("utf8")) as { accepts?: unknown[] }
  console.log(`payment required: ${JSON.stringify(decoded.accepts)}`)
}
console.log(JSON.stringify(await response.json().catch(() => ({})), null, 2))
if (!response.ok) process.exitCode = 1

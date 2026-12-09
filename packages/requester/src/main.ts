// The demo requester agent: before it touches a contract on Sepolia, it asks Concordify.
//
//   pnpm requester -- --address 0x… [--source sourcify|tampered] [--verifier http://localhost:4101 …]
//
// 1. Check the contract against the attestations already on Concordium.
// 2. If that is not Verified and verifiers are given, pay each of them over x402 to check it, then
//    check again.
// 3. Touch the contract only if the verdict is Verified. Otherwise refuse, and say why.
//
// Exit code 0: the requester went ahead. 1: it refused. 3: no answer could be given (refused too).
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import {
  AGENT_REGISTRY,
  attestationsFor,
  type CheckResult,
  checkContract,
  connectRegistryMcp,
  connectTestnet,
  fetchSourcifyBundle,
  type Hash,
  loadWallet,
  openRegistry,
  sourceHash,
  type SourceBundleJson,
  tamperSource,
  TESTNET_CAIP2,
  testnetFactSources,
} from "@concordify/core"
import { EVM_CHAINS, rpcCodeReader } from "@concordify/engine"
import { ExactConcordiumScheme } from "@x402/concordium/exact/client"
import { decodePaymentResponseHeader, type Network, wrapFetchWithPaymentFromConfig } from "@x402/fetch"
import { type Address, createPublicClient, http, keccak256, parseAbi } from "viem"

const ENS = "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e"
const SEPOLIA = 11155111n

const { values } = parseArgs({
  options: {
    address: { type: "string", default: ENS },
    source: { type: "string", default: "sourcify" },
    verifier: { type: "string", multiple: true, default: [] },
    wallet: { type: "string", default: "requester" },
  },
})
const address = values.address.toLowerCase() as Address
const target = { targetChain: `eip155:${SEPOLIA}`, address }
const root = new URL("../../../", import.meta.url)

const wallet = await loadWallet(values.wallet)
const ethereum = JSON.parse(await readFile(new URL(`.secrets/${values.wallet}-eth.json`, root), "utf8").catch(() => "{}")) as {
  address?: string
}
console.log(`requester agent: Concordium ${wallet.address.address}${ethereum.address ? `, Ethereum ${ethereum.address}` : ""}`)
console.log(`wants to call ${address} on Sepolia, built from the ${values.source} source\n`)

// The source the requester is about to rely on.
let bundle: SourceBundleJson | undefined
try {
  bundle = await fetchSourcifyBundle(SEPOLIA, address)
  if (values.source === "tampered") bundle = tamperSource(bundle, "owner == msg.sender", "owner == tx.origin")
} catch (error) {
  console.log(`no source available: ${error instanceof Error ? error.message : error}`)
}
const wanted: Hash | undefined = bundle === undefined ? undefined : sourceHash(bundle)

const grpc = await connectTestnet()
const mcp = await connectRegistryMcp()
const deployment = JSON.parse(await readFile(new URL("deployments/testnet.json", root), "utf8"))
const registry = await openRegistry(grpc, { index: BigInt(deployment.instance.index), subindex: BigInt(deployment.instance.subindex) })
const readCode = rpcCodeReader()

async function gate(): Promise<CheckResult> {
  if (wanted === undefined) return { answered: true, status: "Unverified", codeHash: "0x" as Hash, attestationCount: 0, bySource: [] }
  return checkContract(
    {
      codeHash: async () => keccak256(await readCode({ chainId: SEPOLIA, address })) as Hash,
      attestationsFor: (t) => attestationsFor(grpc, registry, t),
      facts: testnetFactSources(grpc, mcp, AGENT_REGISTRY),
    },
    target,
    { trustedRegistries: [AGENT_REGISTRY], now: new Date() },
    wanted,
  )
}

const describe = (result: CheckResult) => {
  if (!result.answered) return `Unverified (no answer could be given: ${result.error})`
  const group = result.bySource[0]
  return group === undefined
    ? `${result.status} (nobody has attested to this source)`
    : `${result.status} (matched by ${group.matchedBy.length}, mismatched by ${group.mismatchedBy.length} accountable verifier(s))`
}

/** Pays one verifier over x402 to check the source. */
async function requestVerification(url: string) {
  const status = (await (await fetch(url)).json()) as { account: string }
  const network = TESTNET_CAIP2 as Network
  const pay = wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network, client: new ExactConcordiumScheme({ accountAddress: wallet.address, signer: wallet.signer }) }],
    spendControls: { allowedAssets: [{ network, asset: "CCD", maxAmountPerPayment: "2000000" }] },
    policies: [(_version, accepts) => accepts.filter((accept) => accept.payTo === status.account)],
  })
  const response = await pay(`${url}/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chain_id: target.targetChain, address, source: bundle }),
  })
  const body = (await response.json().catch(() => ({}))) as { verdict?: string; attest_tx?: string; cached?: boolean; error?: string }
  const settled = response.headers.get("payment-response")
  const payment = settled === null ? undefined : decodePaymentResponseHeader(settled).transaction
  console.log(
    `  ${url}: HTTP ${response.status} ${body.verdict ?? body.error ?? ""}` +
      `${body.cached ? " (already attested, free)" : ""}` +
      `${payment ? `\n    paid 1 CCD: https://ccdexplorer.io/testnet/transaction/${payment}` : ""}` +
      `${body.attest_tx ? `\n    attested: https://ccdexplorer.io/testnet/transaction/${body.attest_tx}` : ""}`,
  )
}

try {
  let result = await gate()
  console.log(`Concordify says: ${describe(result)}`)
  if (result.status !== "Verified" && result.answered && bundle !== undefined && values.verifier.length > 0) {
    console.log(`\nasking ${values.verifier.length} verifier(s), paying over x402:`)
    for (const url of values.verifier) await requestVerification(url)
    result = await gate()
    console.log(`\nConcordify says: ${describe(result)}`)
  }

  if (result.status === "Verified") {
    console.log("\nGATE: ALLOWED. The deployed code is what the source says, per independent accountable verifiers.")
    if (address === ENS) {
      const client = createPublicClient({ transport: http(process.env.SEPOLIA_RPC_URL ?? EVM_CHAINS["11155111"].rpc) })
      const owner = await client.readContract({
        address,
        abi: parseAbi(["function owner(bytes32 node) view returns (address)"]),
        functionName: "owner",
        args: [`0x${"00".repeat(32)}`],
      })
      console.log(`proceeding: ENS root owner on Sepolia is ${owner}`)
    }
    process.exitCode = 0
  } else {
    console.log(`\nGATE: REFUSED. ${result.status}: the requester will not touch this contract.`)
    process.exitCode = result.answered ? 1 : 3
  }
} finally {
  await mcp.close()
}

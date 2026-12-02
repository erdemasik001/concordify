// Runs one verifier agent against testnet.
//
//   pnpm verifier --name verifier-a [--port 4101]
//
// Needs: the wallet `<name>` in .secrets/, its agent in deployments/agents.json (pnpm
// register-agent), the registry in deployments/testnet.json, and a facilitator (pnpm facilitator).
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import {
  AGENT_REGISTRY,
  attest,
  attestationsFor,
  connectTestnet,
  loadWallet,
  openRegistry,
  TESTNET_CAIP2,
  validBadges,
} from "@concordify/core"
import { rpcCodeReader, verify } from "@concordify/engine"
import { HTTPFacilitatorClient } from "@x402/core/server"
import { createVerifierApp } from "./app"

const { values } = parseArgs({
  options: { name: { type: "string", default: "verifier-a" }, port: { type: "string" } },
})
const name = values.name
const port = Number(values.port ?? process.env.VERIFIER_PORT ?? 4101)

const readJson = async <T>(path: string): Promise<T> =>
  JSON.parse(await readFile(new URL(`../../../${path}`, import.meta.url), "utf8")) as T

const deployment = await readJson<{ instance: { index: string; subindex: string } }>("deployments/testnet.json")
const agents = await readJson<Record<string, { account: string; tokenId: string; badgeValid?: boolean }>>("deployments/agents.json")
const agent = agents[name]
if (agent === undefined) throw new Error(`${name} is not registered as an agent. Run: pnpm register-agent ${name}`)

const grpc = await connectTestnet()
const wallet = await loadWallet(name)
if (wallet.address.address !== agent.account) throw new Error(`${name}'s wallet is not the account its agent is registered to.`)
const registry = await openRegistry(grpc, {
  index: BigInt(deployment.instance.index),
  subindex: BigInt(deployment.instance.subindex),
})
const readCode = rpcCodeReader()
const tokenId = BigInt(agent.tokenId)

const app = createVerifierApp({
  paymentNetwork: TESTNET_CAIP2,
  facilitator: new HTTPFacilitatorClient({ url: process.env.FACILITATOR_URL ?? "http://localhost:4020" }),
  account: wallet.address.address,
  agent: { registry: AGENT_REGISTRY, tokenId },
  priceMicroCcd: BigInt(process.env.VERIFY_PRICE_MICROCCD ?? 1_000_000),
  readCode,
  verifySource: (input) => verify(input, { readCode }),
  attestationsFor: (target) => attestationsFor(grpc, registry, target),
  attest: (input) =>
    attest(grpc, registry, wallet, { ...input, agentRegistry: AGENT_REGISTRY, agentTokenId: tokenId, evidenceUri: "" }),
  hasValidBadge: async (account) => (await validBadges(account)).length > 0,
  log: (line) => console.log(`[${name}] ${line}`),
})

app.listen(port, () => {
  console.log(`[${name}] verifier on http://localhost:${port}, account ${wallet.address.address}, agent token ${tokenId}`)
})

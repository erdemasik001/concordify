// The Concordify explorer: a page, and a read-only JSON API over the same code the CLI uses.
// It never writes to any chain and holds no keys.
//
//   pnpm web            http://localhost:4300
//
//   GET /api/check?address=0x…&source=any|sourcify|tampered   the verdict, as `concordify check`
//   GET /api/agents                                           the demo's agents, with live badges
//   GET /api/recent?limit=12                                  the latest attestations
import { readFile } from "node:fs/promises"
import {
  AGENT_REGISTRY,
  attestationsFor,
  checkContract,
  connectRegistryMcp,
  connectTestnet,
  fetchSourcifyBundle,
  type Hash,
  openRegistry,
  readAttestation,
  readConfig,
  type RegistryMcp,
  sourceHash,
  tamperSource,
  testnetFactSources,
  validBadges,
} from "@concordify/core"
import { rpcCodeReader } from "@concordify/engine"
import express from "express"
import { type Address, isAddress, keccak256 } from "viem"

const port = Number(process.env.WEB_PORT ?? 4300)
const root = new URL("../../", import.meta.url)
const SEPOLIA = 11155111n

const deployment = JSON.parse(await readFile(new URL("deployments/testnet.json", root), "utf8"))
const instance = { index: BigInt(deployment.instance.index), subindex: BigInt(deployment.instance.subindex) }
const grpc = await connectTestnet()
const registry = await openRegistry(grpc, instance)
const readCode = rpcCodeReader()

let mcp: RegistryMcp | undefined
const registryMcp = async () => (mcp ??= await connectRegistryMcp())

const agents = async () =>
  JSON.parse(await readFile(new URL("deployments/agents.json", root), "utf8")) as Record<
    string,
    { account: string; tokenId: string; tokenAddress?: string; agentUri?: string }
  >

/** Testnet nodes time out now and then; a read is retried twice before the page shows an error. */
async function retry<T>(read: () => Promise<T>, attempts = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read()
    } catch (error) {
      if (attempt >= attempts) throw error
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
    }
  }
}

const json = (value: unknown) => JSON.parse(JSON.stringify(value, (_, v) => (typeof v === "bigint" ? v.toString() : v)))

const app = express()
app.disable("x-powered-by")
app.use(express.static(new URL("static/", import.meta.url).pathname, { index: "index.html" }))

app.get("/api/check", async (request, response) => {
  const address = String(request.query.address ?? "").trim()
  const source = String(request.query.source ?? "any")
  if (!isAddress(address, { strict: false })) {
    response.status(400).json({ error: "address must be a 20-byte hex address on Sepolia" })
    return
  }
  let wanted: Hash | undefined
  let sourceNote: string | undefined
  try {
    if (source === "sourcify" || source === "tampered") {
      const bundle = await fetchSourcifyBundle(SEPOLIA, address)
      wanted = sourceHash(source === "tampered" ? tamperSource(bundle, "owner == msg.sender", "owner == tx.origin") : bundle)
      sourceNote = source === "tampered" ? "Sourcify source with owner == msg.sender changed to owner == tx.origin" : `Sourcify source (${bundle.contract})`
    }
  } catch (error) {
    response.status(422).json({ error: error instanceof Error ? error.message : String(error) })
    return
  }
  const target = { targetChain: `eip155:${SEPOLIA}`, address: address.toLowerCase() }
  const result = await checkContract(
    {
      codeHash: async () => keccak256(await readCode({ chainId: SEPOLIA, address: address as Address })) as Hash,
      attestationsFor: (t) => attestationsFor(grpc, registry, t),
      facts: testnetFactSources(grpc, await registryMcp(), AGENT_REGISTRY),
    },
    target,
    { trustedRegistries: [AGENT_REGISTRY], now: new Date() },
    wanted,
  )
  const names = Object.fromEntries(Object.entries(await agents()).map(([name, a]) => [a.account, name]))
  response.json(json({ target, source, sourceHash: wanted, sourceNote, names, registry: instance, result }))
})

app.get("/api/agents", async (_request, response) => {
  const list = await agents()
  const rows = await Promise.all(
    Object.entries(list).map(async ([name, agent]) => {
      let badgeValid: boolean | null = null
      try {
        badgeValid = (await validBadges(agent.account)).some((b) => String(b.token_id) === agent.tokenId)
      } catch {
        badgeValid = null
      }
      return { name, ...agent, badgeValid }
    }),
  )
  response.json(rows)
})

app.get("/api/recent", async (request, response) => {
  const limit = Math.min(Number(request.query.limit ?? 12) || 12, 24)
  try {
    const { attestationCount } = await retry(() => readConfig(grpc, registry))
    const ids: bigint[] = []
    for (let id = attestationCount - 1n; id >= 0n && ids.length < limit; id--) ids.push(id)
    // The registry also holds the deployment's smoke tests, made against a made-up target chain.
    // They are real attestations, but not about any contract, so the explorer leaves them out.
    const rows = (await Promise.all(ids.map((id) => retry(() => readAttestation(grpc, registry, id))))).filter(
      (row) => row !== undefined && row.targetChain.startsWith("eip155:"),
    )
    const names = Object.fromEntries(Object.entries(await agents()).map(([name, a]) => [a.account, name]))
    response.json(json({ total: attestationCount, registry: instance, names, items: rows }))
  } catch (error) {
    response.status(503).json({ error: error instanceof Error ? error.message : String(error) })
  }
})

app.listen(port, () => console.log(`Concordify explorer on http://localhost:${port}`))

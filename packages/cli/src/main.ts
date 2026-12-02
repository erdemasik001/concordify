// concordify check <chainId> <address> [--source sourcify | tampered | path/to/bundle.json] [--json]
//                  [--trusted-idp 0,3]
//
// Exit codes: 0 Verified, 1 not verified, 2 Disputed, 3 no answer could be given.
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
  openRegistry,
  sourceHash,
  tamperSource,
  testnetFactSources,
} from "@concordify/core"
import { rpcCodeReader } from "@concordify/engine"
import { type Address, keccak256 } from "viem"
import { EXIT_CODES, exitCodeOf, renderReport } from "./report"

const usage = "usage: concordify check <chainId> <address> [--source sourcify|tampered|<file>] [--json] [--trusted-idp 0,3]"
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    source: { type: "string" },
    json: { type: "boolean", default: false },
    "trusted-idp": { type: "string" },
    registry: { type: "string" },
  },
})
const [command, chain, address] = positionals
if (command !== "check" || chain === undefined || address === undefined) {
  console.error(usage)
  process.exit(EXIT_CODES.unanswered)
}
const chainId = BigInt(chain.replace(/^eip155:/, ""))
const target = { targetChain: `eip155:${chainId}`, address: address.toLowerCase() }

const root = new URL("../../../", import.meta.url)
const instance = async () => {
  if (values.registry !== undefined) {
    const [index, subindex = "0"] = values.registry.replace(/[<>]/g, "").split(",")
    return { index: BigInt(index ?? ""), subindex: BigInt(subindex) }
  }
  const deployment = JSON.parse(await readFile(new URL("deployments/testnet.json", root), "utf8"))
  return { index: BigInt(deployment.instance.index), subindex: BigInt(deployment.instance.subindex) }
}

/** Names for the demo's accounts, from deployments/agents.json, so reports are readable. */
const accountNames = async (): Promise<Map<string, string>> => {
  const agents = JSON.parse(await readFile(new URL("deployments/agents.json", root), "utf8").catch(() => "{}"))
  return new Map(Object.entries(agents as Record<string, { account: string }>).map(([name, { account }]) => [account, name]))
}

let wanted: Hash | undefined
let result: CheckResult
const mcp = await connectRegistryMcp().catch(() => undefined)
try {
  if (values.source !== undefined) {
    const bundle =
      values.source === "sourcify" || values.source === "tampered"
        ? await fetchSourcifyBundle(chainId, address)
        : JSON.parse(await readFile(values.source, "utf8"))
    wanted = sourceHash(values.source === "tampered" ? tamperSource(bundle, "owner == msg.sender", "owner == tx.origin") : bundle)
  }
  if (mcp === undefined) throw new Error("The Agent Registry cannot be reached.")
  const grpc = await connectTestnet()
  const registry = await openRegistry(grpc, await instance())
  const readCode = rpcCodeReader()
  result = await checkContract(
    {
      codeHash: async () => keccak256(await readCode({ chainId, address: address as Address })) as Hash,
      attestationsFor: (t) => attestationsFor(grpc, registry, t),
      facts: testnetFactSources(grpc, mcp, AGENT_REGISTRY),
    },
    target,
    {
      trustedRegistries: [AGENT_REGISTRY],
      ...(values["trusted-idp"] !== undefined && { trustedIdentityProviders: values["trusted-idp"].split(",").map(Number) }),
      now: new Date(),
    },
    wanted,
  )
} catch (error) {
  result = { answered: false, status: "Unverified", error: error instanceof Error ? error.message : String(error) }
} finally {
  await mcp?.close()
}

if (values.json) {
  console.log(JSON.stringify(result, (_, value) => (typeof value === "bigint" ? value.toString() : value), 2))
} else {
  const names = await accountNames()
  console.log(
    renderReport(result, target, {
      account: (account) => names.get(account),
      source: (hash) => (hash === wanted ? `the ${values.source} source` : undefined),
    }),
  )
}
process.exit(exitCodeOf(result))

// Phase 0 spike: checks every "fixed technical fact" of the plan against the live testnet before any
// code relies on it. Read-only unless wallet exports are present. Prints addresses, never keys.
//
//   pnpm spike            run every step that can run
//   pnpm spike --json     also write the raw answers to docs/spike-run.json
import { writeFile } from "node:fs/promises"
import {
  ContractAddress,
  ContractName,
  displayTypeSchemaTemplate,
  EntrypointName,
  getUpdateContractParameterSchema,
} from "@concordium/web-sdk"
import { ConcordiumGRPCNodeClient, credentials } from "@concordium/web-sdk/nodejs"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

// Testnet only. The registry MCP defaults to mainnet, so every call names the network.
const NETWORK = "testnet"
const TESTNET_GENESIS = "4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796"
const MCP_URL = process.env.AGENT_REGISTRY_MCP_URL ?? "https://agent-registry-mcp.concordium.com/mcp"
const GRPC_HOST = process.env.CONCORDIUM_GRPC_HOST ?? "grpc.testnet.concordium.com"
const GRPC_PORT = Number(process.env.CONCORDIUM_GRPC_PORT ?? 20000)

const run: Record<string, unknown> = { at: new Date().toISOString(), network: NETWORK }
const heading = (text: string) => console.log(`\n== ${text}`)

async function mcpClient(): Promise<Client> {
  const client = new Client({ name: "concordify-spike", version: "0.0.1" })
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)))
  return client
}

/** Calls a registry MCP tool on testnet and returns its JSON answer. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const result = await client.callTool({ name, arguments: { ...args, network: NETWORK } })
  const text = (result.content as { type: string; text?: string }[]).find((part) => part.type === "text")?.text ?? ""
  if (result.isError) throw new Error(`${name}: ${text}`)
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

async function step1Registry(client: Client) {
  heading("1. Registry deployments on testnet (MCP)")
  const tools = (await client.listTools()).tools.map((tool) => tool.name)
  console.log(`MCP tools: ${tools.length}`)
  const info = await call(client, "contract_info")
  const capabilities = await call(client, "agent_registry_capabilities")
  const status = await call(client, "network_status")
  console.log(JSON.stringify({ info, status }, null, 2))
  Object.assign(run, { mcpTools: tools, contractInfo: info, capabilities, networkStatus: status })
  return info
}

async function step1Chain(grpc: ConcordiumGRPCNodeClient) {
  heading("1b. Chain identity (gRPC)")
  const consensus = await grpc.getConsensusStatus()
  const genesis = consensus.genesisBlock.toString()
  if (genesis !== TESTNET_GENESIS) throw new Error(`Not testnet: genesis block is ${genesis}`)
  const caip2 = `ccd:${genesis.slice(0, 32)}`
  console.log(`genesis ${genesis}\nCAIP-2  ${caip2}`)
  Object.assign(run, { genesis, caip2 })
}

/** Lists a contract's entrypoints and, where the embedded schema has one, each parameter's shape. */
async function step4Entrypoints(grpc: ConcordiumGRPCNodeClient, label: string, index: bigint) {
  heading(`4. ${label} <${index},0>: entrypoints from the instance and its embedded schema`)
  const instance = await grpc.getInstanceInfo(ContractAddress.create(index, 0n))
  const contract = ContractName.fromInitName(instance.name)
  const schema = await grpc.getEmbeddedSchema(instance.sourceModule).catch(() => undefined)
  console.log(`contract "${contract.value}", module ${instance.sourceModule.moduleRef}, owner ${instance.owner.address}`)
  console.log(`embedded schema: ${schema === undefined ? "none" : `${schema.buffer.byteLength} bytes`}`)
  const module = schema?.buffer
  const entrypoints: Record<string, unknown> = {}
  for (const method of instance.methods) {
    const name = method.value.slice(contract.value.length + 1)
    let parameter: unknown = "?"
    if (module !== undefined) {
      try {
        const type = getUpdateContractParameterSchema(module, contract, EntrypointName.fromString(name))
        parameter = JSON.parse(displayTypeSchemaTemplate(Uint8Array.from(type).buffer))
      } catch {
        parameter = "(no parameter schema)"
      }
    }
    entrypoints[name] = parameter
    console.log(`- ${name}  ${JSON.stringify(parameter)}`)
  }
  run[label] = { contract: contract.value, module: instance.sourceModule.moduleRef, entrypoints }
}

const mcp = await mcpClient()
const grpc = new ConcordiumGRPCNodeClient(GRPC_HOST, GRPC_PORT, credentials.createSsl())
try {
  await step1Chain(grpc)
  const info = await step1Registry(mcp)
  const index = (value: unknown): bigint | undefined => {
    const match = JSON.stringify(value ?? "").match(/"?index"?\s*:\s*(\d+)|<(\d+),\s*\d+>/)
    return match ? BigInt(match[1] ?? match[2] ?? "0") : undefined
  }
  const cis8004 = index(info.cis8004 ?? info.agent_registry) ?? 12802n
  const cis8 = index(info.cis8 ?? info.external_key_registry) ?? 12801n
  await step4Entrypoints(grpc, "cis8004", cis8004)
  await step4Entrypoints(grpc, "cis8", cis8)
  heading("4b. What agentOf answers for an existing agent (token 1), and its badge")
  const sample = await call(mcp, "agent_of", { token_id: 1 })
  const badge = sample?.token_address ? await call(mcp, "check_badge", { id: sample.token_address }) : undefined
  console.log(JSON.stringify({ sample, badge }, null, 2))
  Object.assign(run, { sampleAgent: sample, sampleBadge: badge })
  heading("2, 3, 5: wallet loading, agent registration, x402 payment")
  console.log("Not run: these need funded wallet exports in .secrets/.")
  if (process.argv.includes("--json")) {
    const json = JSON.stringify(run, (_, value) => (typeof value === "bigint" ? value.toString() : value), 2)
    await writeFile(new URL("../docs/spike-run.json", import.meta.url), `${json}\n`)
    console.log("\nWrote docs/spike-run.json")
  }
} finally {
  await mcp.close()
}

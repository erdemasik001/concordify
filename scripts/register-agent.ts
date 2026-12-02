// Registers one of Concordify's agents in the testnet Agent Registry and gives it a valid
// Verified by Concordium badge. Safe to run again: each step is skipped once it is done.
//
//   pnpm register-agent <verifier-a | verifier-b | verifier-c | evil | requester>
//
// 1. Mint the agent NFT to the wallet (`register`), unless the wallet already has it.
// 2. Build the Agent Card for that token id with the registry's own card builder.
// 3. Publish the card's exact bytes to the `agent-cards` branch on GitHub, and wait until the
//    public URL serves them.
// 4. Pin the card's URL and SHA-256 on chain (`setAgentURI`).
// 5. Ask the badge service whether the badge is now valid.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import {
  type AgentRecord,
  type BuiltUpdate,
  connectRegistryMcp,
  connectTestnet,
  explorerUrl,
  loadWallet,
  mintedTokenIds,
  sendBuiltUpdate,
  TESTNET_CAIP2,
} from "@concordify/core"

const REPOSITORY = "erdemasik001/concordify"
const CARD_BRANCH = "agent-cards"
const cardPath = (name: string) => `agent-cards/${name}.json`
const cardUrl = (name: string) => `https://raw.githubusercontent.com/${REPOSITORY}/${CARD_BRANCH}/${cardPath(name)}`
const RECORDS = new URL("../deployments/agents.json", import.meta.url)

type Role = { title: string; description: string; skills: object[]; services: Record<string, string> }

const verifier = (letter: string, port: number): Role => ({
  title: `Concordify verifier ${letter.toUpperCase()}`,
  description:
    "Rebuilds the source claimed for an EVM contract, compares it with the code deployed on chain, and records " +
    "its verdict in the Concordify attestation registry on Concordium. Paid per check over x402.",
  skills: [
    {
      id: "verify-contract-source",
      name: "Verify contract source",
      description: "Recompiles a Solidity source bundle and compares it with a contract's deployed bytecode.",
      tags: ["solidity", "verification", "x402"],
    },
  ],
  services: {
    verify: `${process.env[`VERIFIER_${letter.toUpperCase()}_URL`] ?? `http://localhost:${port}`}/verify`,
    payment: `x402 exact, CCD, ${TESTNET_CAIP2}`,
    attestationRegistry: `${TESTNET_CAIP2}:13198.0`,
  },
})

const ROLES: Record<string, Role> = {
  "verifier-a": verifier("a", 4101),
  "verifier-b": verifier("b", 4102),
  "verifier-c": verifier("c", 4103),
  evil: { ...verifier("evil", 4199), title: "Concordify demo verifier (dishonest by design)" },
  requester: {
    title: "Concordify demo requester",
    description:
      "A demo agent that asks Concordify verifiers to check a contract's source before it interacts with the " +
      "contract, and pays for each check over x402.",
    skills: [
      {
        id: "check-contract-before-use",
        name: "Check a contract before use",
        description: "Refuses to touch a contract unless independent verifiers agree its source is what is deployed.",
        tags: ["safety", "x402"],
      },
    ],
    services: {},
  },
}

type AgentRecordFile = Record<
  string,
  {
    account: string
    tokenId: string
    tokenAddress?: string
    registerTransaction: string
    agentUri?: string
    metadataHash?: string
    setUriTransaction?: string
    badgeValid?: boolean
  }
>

const sha256 = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function readRecords(): Promise<AgentRecordFile> {
  return JSON.parse(await readFile(RECORDS, "utf8").catch(() => "{}")) as AgentRecordFile
}
async function writeRecords(records: AgentRecordFile) {
  await mkdir(new URL(".", RECORDS), { recursive: true })
  await writeFile(RECORDS, `${JSON.stringify(records, null, 2)}\n`)
}

const gh = (...args: string[]) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

/** Publishes the card's bytes to the card branch, creating the branch from main if needed. */
function publishCard(name: string, card: string) {
  try {
    gh("api", `repos/${REPOSITORY}/git/ref/heads/${CARD_BRANCH}`)
  } catch {
    const main = JSON.parse(gh("api", `repos/${REPOSITORY}/git/ref/heads/main`)).object.sha as string
    gh("api", "-X", "POST", `repos/${REPOSITORY}/git/refs`, "-f", `ref=refs/heads/${CARD_BRANCH}`, "-f", `sha=${main}`)
    console.log(`created branch ${CARD_BRANCH}`)
  }
  let existing: string | undefined
  try {
    existing = JSON.parse(gh("api", `repos/${REPOSITORY}/contents/${cardPath(name)}?ref=${CARD_BRANCH}`)).sha
  } catch {
    existing = undefined
  }
  const args = [
    "api", "-X", "PUT", `repos/${REPOSITORY}/contents/${cardPath(name)}`,
    "-f", `message=Publish the Agent Card of ${name}`,
    "-f", `branch=${CARD_BRANCH}`,
    "-f", `content=${Buffer.from(card, "utf8").toString("base64")}`,
  ]
  if (existing !== undefined) args.push("-f", `sha=${existing}`)
  gh(...args)
}

/** Waits until the public URL serves exactly these bytes. */
async function waitUntilServed(url: string, hash: string, timeoutMs = 600_000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const response = await fetch(`${url}?nocache=${Date.now()}`, { cache: "no-store" }).catch(() => undefined)
    if (response?.ok && sha256(new Uint8Array(await response.arrayBuffer())) === hash) return
    if (Date.now() > deadline) throw new Error(`${url} still does not serve the card after ${timeoutMs / 1000} s.`)
    await sleep(10_000)
  }
}

const name = process.argv[2] ?? ""
const role = ROLES[name]
if (role === undefined) throw new Error(`Usage: pnpm register-agent <${Object.keys(ROLES).join(" | ")}>`)

const grpc = await connectTestnet()
const mcp = await connectRegistryMcp()
const wallet = await loadWallet(name)
const account = wallet.address.address
const records = await readRecords()
console.log(`${name}: account ${account}`)

try {
  // 1. Register.
  let record = records[name]
  if (record !== undefined && record.account !== account) {
    throw new Error(`deployments/agents.json has ${name} under another account (${record.account}).`)
  }
  if (record === undefined) {
    const built = await mcp.call<BuiltUpdate>("build_register", { sender: account })
    const { hash, summary } = await sendBuiltUpdate(grpc, wallet, built)
    const [tokenId, ...others] = mintedTokenIds(summary)
    if (tokenId === undefined || others.length > 0) throw new Error(`Transaction ${hash} minted no single token.`)
    record = { account, tokenId: tokenId.toString(), registerTransaction: hash }
    records[name] = record
    await writeRecords(records)
    console.log(`registered token ${tokenId}  ${explorerUrl.transaction(hash)}`)
  } else {
    console.log(`already registered as token ${record.tokenId}`)
  }

  // The chain is the authority on who owns the token, not our records.
  const agent = await mcp.call<AgentRecord | null>("agent_of", { token_id: Number(record.tokenId) })
  if (agent?.owner_account !== account || agent.status !== "Active") {
    throw new Error(`Token ${record.tokenId} is not an Active agent owned by ${account}.`)
  }

  // 2. Build the card.
  const uri = cardUrl(name)
  const card = await mcp.call<{ agent_card_json: string; metadata_hash_hex: string; token_address: string }>(
    "build_agent_card",
    {
      name: role.title,
      description: role.description,
      agent_uri: uri,
      owner_account: account,
      token_id: Number(record.tokenId),
      version: "1.0.0",
      skills: role.skills,
      ...(Object.keys(role.services).length > 0 && { services: role.services }),
      provider: { organization: "Concordify", url: `https://github.com/${REPOSITORY}` },
      documentation_url: `https://github.com/${REPOSITORY}`,
    },
  )
  if (sha256(card.agent_card_json) !== card.metadata_hash_hex) {
    throw new Error("The card builder's hash is not the SHA-256 of the card it returned.")
  }
  record.tokenAddress = card.token_address
  await mkdir(new URL("../agent-cards/", import.meta.url), { recursive: true })
  await writeFile(new URL(`../${cardPath(name)}`, import.meta.url), card.agent_card_json)

  // 3. Publish it, unless the chain already pins these exact bytes at this URL.
  const pinned = agent.agent_uri === uri && agent.metadata_hash_hex === card.metadata_hash_hex
  if (!pinned) {
    publishCard(name, card.agent_card_json)
    console.log(`published ${uri}; waiting until it is served...`)
    await waitUntilServed(uri, card.metadata_hash_hex)
    console.log("served")

    // 4. Pin URL and hash on chain.
    const built = await mcp.call<BuiltUpdate>("build_set_agent_uri", {
      token_id: Number(record.tokenId),
      agent_uri: uri,
      metadata_hash_hex: card.metadata_hash_hex,
      sender: account,
    })
    const { hash } = await sendBuiltUpdate(grpc, wallet, built)
    record.setUriTransaction = hash
    console.log(`setAgentURI  ${explorerUrl.transaction(hash)}`)
  } else {
    console.log("the chain already pins this card")
  }
  record.agentUri = uri
  record.metadataHash = card.metadata_hash_hex

  // 5. Check the badge.
  const badge = await mcp.call<{ badge_valid: boolean; checks: Record<string, boolean>; issues?: unknown[] }>(
    "check_badge",
    { id: card.token_address },
  )
  record.badgeValid = badge.badge_valid
  await writeRecords(records)
  console.log(`badge ${card.token_address}: ${badge.badge_valid ? "VALID" : "NOT VALID"}`)
  console.log(JSON.stringify(badge.checks))
  if (!badge.badge_valid) {
    console.log(JSON.stringify(badge.issues, null, 2))
    process.exitCode = 1
  }
} finally {
  await mcp.close()
}

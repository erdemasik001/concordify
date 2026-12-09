// Binds an Ethereum (Sepolia) key to a Concordium account through CIS-8, and names it as the
// account's agent's external reference in CIS-8004. Afterwards anyone can go from the Ethereum
// address to the agent, and from the agent to the account and its identity credential.
//
//   pnpm bind-ethereum [requester]
//
// The Ethereum key is generated on first run and kept in .secrets/<name>-eth.json. It never needs
// ETH: it only signs the CIS-8 proof. Safe to run again: done steps are skipped.
import { chmod, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import {
  type AgentRecord,
  type BuiltUpdate,
  connectRegistryMcp,
  connectTestnet,
  explorerUrl,
  loadWallet,
  secretsDir,
  sendBuiltUpdate,
} from "@concordify/core"
import { type Hex, hexToBytes } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"

const CIS8 = { index: 12801, subindex: 0 }
const NAMESPACE = "eip155:11155111"
const KEY_TYPE = "secp256k1-uncompressed"
const SCHEME = "ethereum-personal-sign"

const name = process.argv[2] ?? "requester"
const keyFile = join(secretsDir(), `${name}-eth.json`)

/** The account's Ethereum key, created once. Only the address is ever printed. */
async function ethereumKey(): Promise<Hex> {
  const existing = await readFile(keyFile, "utf8").catch(() => undefined)
  if (existing !== undefined) return (JSON.parse(existing) as { privateKey: Hex }).privateKey
  const privateKey = generatePrivateKey()
  const address = privateKeyToAccount(privateKey).address
  await writeFile(keyFile, `${JSON.stringify({ network: "sepolia", address, privateKey }, null, 2)}\n`, { mode: 0o600 })
  await chmod(keyFile, 0o600)
  console.log(`created a Sepolia key for ${name} in ${keyFile}`)
  return privateKey
}

const records = JSON.parse(await readFile(new URL("../deployments/agents.json", import.meta.url), "utf8")) as Record<
  string,
  { tokenId: string; account: string }
>
const agent = records[name]
if (agent === undefined) throw new Error(`${name} is not registered as an agent. Run: pnpm register-agent ${name}`)

const grpc = await connectTestnet()
const mcp = await connectRegistryMcp()
const wallet = await loadWallet(name)
const signer = privateKeyToAccount(await ethereumKey())
const externalKey = { namespace: NAMESPACE, key_type: KEY_TYPE, public_key_hex: signer.publicKey.slice(2) }
console.log(`${name}: Concordium ${wallet.address.address}, Ethereum ${signer.address}`)

try {
  // 1. CIS-8: prove control of the Ethereum key and record the binding.
  const bound = await mcp.call<{ owner?: string; status?: string } | null>("owner_of_key", { external_key: externalKey })
  if (bound !== null && JSON.stringify(bound).includes(wallet.address.address)) {
    console.log("CIS-8: the key is already bound to this account")
  } else if (bound !== null) {
    throw new Error(`CIS-8: the key is already bound, but not to ${name}: ${JSON.stringify(bound)}`)
  } else {
    const canonical = await mcp.call<{ canonical_bytes_hex?: string; bytes_hex?: string }>("build_cis8_canonical_bytes", {
      concordium_account: wallet.address.address,
      external_namespace: NAMESPACE,
      external_key_namespace: NAMESPACE,
      external_key_type: KEY_TYPE,
      external_public_key_hex: externalKey.public_key_hex,
      proof_scheme: SCHEME,
    })
    const bytesHex = canonical.canonical_bytes_hex ?? canonical.bytes_hex
    if (bytesHex === undefined) throw new Error(`Unexpected canonical bytes answer: ${JSON.stringify(canonical).slice(0, 300)}`)
    const signature = await signer.signMessage({ message: { raw: hexToBytes(`0x${bytesHex.replace(/^0x/, "")}`) } })
    const built = await mcp.call<BuiltUpdate>("build_cis8_register", {
      external_key: externalKey,
      proof: { scheme: SCHEME, signature_hex: signature.slice(2) },
      metadata: [{ key: "role", value: `Concordify ${name}` }],
      sender: wallet.address.address,
    })
    const { hash } = await sendBuiltUpdate(grpc, wallet, built)
    console.log(`CIS-8 registerExternalKey  ${explorerUrl.transaction(hash)}`)
  }

  // 2. CIS-8004: name the binding as the agent's external reference.
  const reference = { contract_address: CIS8, kind: "Cis8", key: externalKey }
  const current = await mcp.call<AgentRecord & { external_reference?: unknown }>("agent_of", { token_id: Number(agent.tokenId) })
  if (JSON.stringify(current.external_reference ?? null).includes(externalKey.public_key_hex)) {
    console.log("CIS-8004: the agent already names this key")
  } else {
    const built = await mcp.call<BuiltUpdate>("build_set_external_reference", {
      token_id: Number(agent.tokenId),
      external_reference: reference,
      sender: wallet.address.address,
    })
    const { hash } = await sendBuiltUpdate(grpc, wallet, built)
    console.log(`CIS-8004 setExternalReference  ${explorerUrl.transaction(hash)}`)
  }

  // 3. Read it back the way a counterparty on Ethereum would: from the key to the agent.
  const found = await mcp.call<AgentRecord | null>("agent_by_external_reference", { external_reference: reference })
  if (found?.token_id !== agent.tokenId || found.owner_account !== wallet.address.address) {
    throw new Error(`Lookup by external reference found ${JSON.stringify(found)?.slice(0, 300)}`)
  }
  console.log(`lookup: Ethereum ${signer.address} → agent ${found.token_id} (${found.token_address}) → account ${found.owner_account}`)
} finally {
  await mcp.close()
}

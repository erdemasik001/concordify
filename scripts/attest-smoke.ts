// Writes one attestation to the deployed registry and reads it back from the chain. The target is
// a made-up chain id, so this never touches the record of a real contract.
//
//   pnpm attest:smoke [wallet-name]      default wallet: owner
import { createHash } from "node:crypto"
import {
  attest,
  attestationsFor,
  connectTestnet,
  explorerUrl,
  type Hash,
  loadWallet,
  openRegistry,
  readConfig,
} from "@concordify/core"
import { readDeployment } from "./deployments"

const sha256 = (text: string): Hash => `0x${createHash("sha256").update(text).digest("hex")}`

const grpc = await connectTestnet()
const deployment = await readDeployment()
const instance = { index: BigInt(deployment.instance.index), subindex: BigInt(deployment.instance.subindex) }
const registry = await openRegistry(grpc, instance)
const wallet = await loadWallet(process.argv[2] ?? "owner")
const config = await readConfig(grpc, registry)
console.log(`registry <${instance.index},${instance.subindex}>, ${config.attestationCount} attestations so far`)

const target = {
  targetChain: "concordify:smoke-test",
  address: `run-${Date.now()}`,
  codeHash: sha256("concordify smoke test code"),
}
const { hash, id } = await attest(grpc, registry, wallet, {
  ...target,
  sourceHash: sha256("concordify smoke test source"),
  verdict: "Error",
  agentRegistry: config.agentRegistry,
  agentTokenId: 0n,
  evidenceUri: "",
  compiler: "none (smoke test)",
})
console.log(`attested  id ${id}  ${explorerUrl.transaction(hash)}`)

const found = await attestationsFor(grpc, registry, target)
const [first] = found
if (found.length !== 1 || first === undefined || first.id !== id || first.attester !== wallet.address.address) {
  throw new Error(`Read back ${found.length} attestations; expected exactly the one just written.`)
}
console.log(`read back id ${first.id}, attester ${first.attester}, at ${first.timestamp.toISOString()}`)

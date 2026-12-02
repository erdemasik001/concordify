// Deploys the attestation registry module to testnet and creates an instance of it, pointing at
// the testnet CIS-8004 Agent Registry. Signs with the `owner` wallet.
//
//   pnpm deploy:registry
import { readFile } from "node:fs/promises"
import {
  calculateModuleReference,
  CcdAmount,
  ContractName,
  Energy,
  isInitContractSummary,
  Parameter,
  Transaction,
  versionedModuleSourceFromBuffer,
} from "@concordium/web-sdk"
import { connectTestnet, explorerUrl, loadWallet, submit } from "@concordify/core"
import { writeDeployment } from "./deployments"

/** The CIS-8004 Agent Registry on testnet, confirmed by `pnpm spike`. */
const AGENT_REGISTRY = { index: 12802n, subindex: 0n }
const MODULE = new URL("../contracts/artifacts/attestation_registry.wasm.v1", import.meta.url)

const grpc = await connectTestnet()
const owner = await loadWallet("owner")
console.log(`owner ${owner.address.address}`)

const bytes = await readFile(MODULE)
const source = versionedModuleSourceFromBuffer(Uint8Array.from(bytes).buffer)
const reference = calculateModuleReference(source)
console.log(`module ${reference.moduleRef}`)

let deployTransaction: string | undefined
const onChain = await grpc.getModuleSource(reference).then(
  () => true,
  () => false,
)
if (onChain) {
  console.log("The module is already on chain; not deploying it again.")
} else {
  const deployed = await submit(grpc, owner, (metadata) => Transaction.deployModule(source).addMetadata(metadata).build())
  deployTransaction = deployed.hash
  console.log(`deployed  ${explorerUrl.transaction(deployed.hash)}`)
}

const parameter = Buffer.alloc(16)
parameter.writeBigUInt64LE(AGENT_REGISTRY.index, 0)
parameter.writeBigUInt64LE(AGENT_REGISTRY.subindex, 8)
const { hash, summary } = await submit(grpc, owner, (metadata) =>
  Transaction.initContract(
    {
      amount: CcdAmount.zero(),
      moduleRef: reference,
      initName: ContractName.fromString("attestation_registry"),
      param: Parameter.fromBuffer(Uint8Array.from(parameter).buffer),
    },
    Energy.create(10_000),
  )
    .addMetadata(metadata)
    .build(),
)
if (!isInitContractSummary(summary)) throw new Error(`Transaction ${hash} did not create an instance.`)
const { index, subindex } = summary.contractInitialized.address

await writeDeployment({
  network: "testnet",
  moduleReference: reference.moduleRef,
  instance: { index: index.toString(), subindex: subindex.toString() },
  admin: owner.address.address,
  agentRegistry: { index: AGENT_REGISTRY.index.toString(), subindex: AGENT_REGISTRY.subindex.toString() },
  ...(deployTransaction !== undefined && { deployTransaction }),
  initTransaction: hash,
  deployedAt: new Date().toISOString(),
})
console.log(`created   ${explorerUrl.transaction(hash)}`)
console.log(`instance  <${index},${subindex}>  ${explorerUrl.instance(index, subindex)}`)
console.log("Wrote deployments/testnet.json")

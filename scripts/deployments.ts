// Where this project's contracts live on testnet. Public data, committed to the repository.
import { mkdir, readFile, writeFile } from "node:fs/promises"

export type Deployment = {
  network: "testnet"
  moduleReference: string
  instance: { index: string; subindex: string }
  admin: string
  agentRegistry: { index: string; subindex: string }
  deployTransaction?: string
  initTransaction: string
  deployedAt: string
}

const file = new URL("../deployments/testnet.json", import.meta.url)

export async function readDeployment(): Promise<Deployment> {
  const text = await readFile(file, "utf8").catch(() => undefined)
  if (text === undefined) throw new Error("No deployments/testnet.json yet. Run `pnpm deploy:registry` first.")
  return JSON.parse(text) as Deployment
}

export async function writeDeployment(deployment: Deployment): Promise<void> {
  await mkdir(new URL(".", file), { recursive: true })
  await writeFile(file, `${JSON.stringify(deployment, null, 2)}\n`)
}

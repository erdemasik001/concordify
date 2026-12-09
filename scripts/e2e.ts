// End-to-end check of the demo scenarios against what is on chain now: the deployed code on Sepolia,
// the attestations in the registry on Concordium, and every attester's agent, badge and identity
// credential. Read-only: it pays nothing and writes nothing.
//
//   pnpm e2e
//
// Attestations are append-only, so the paid steps that created them cannot be replayed from
// scratch on the same registry; they are recorded with transaction links in docs/evidence.md.
import { spawnSync } from "node:child_process"

const ENS = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e"
const scenarios = [
  { name: "ENS registry, true source", args: [ENS, "--source", "sourcify"], status: "VERIFIED", exit: 0 },
  { name: "ENS registry, tampered source", args: [ENS, "--source", "tampered"], status: "MISMATCH", exit: 1, orDisputed: true },
  { name: "Multicall3, nobody has attested", args: ["0xcA11bde05977b3631167028862bE2a173976CA11"], status: "UNVERIFIED", exit: 1 },
]

let failed = 0
for (const scenario of scenarios) {
  const run = spawnSync("pnpm", ["-s", "concordify", "check", "11155111", ...scenario.args], { encoding: "utf8" })
  const line = run.stdout.split("\n").find((text) => /^(VERIFIED|WEAKLYVERIFIED|DISPUTED|MISMATCH|UNVERIFIED)/.test(text)) ?? ""
  const disputed = scenario.orDisputed && line.startsWith("DISPUTED") && run.status === 2
  const ok = disputed || (line.startsWith(scenario.status) && run.status === scenario.exit)
  if (!ok) failed++
  console.log(`${ok ? "PASS" : "FAIL"}  ${scenario.name}: ${line || run.stderr.trim().split("\n").pop()} (exit ${run.status})`)
}
console.log(failed === 0 ? "\nall scenarios pass" : `\n${failed} scenario(s) failed`)
process.exitCode = failed === 0 ? 0 : 1

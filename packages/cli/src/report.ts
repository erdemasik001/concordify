// Renders a check result for people. Pure, so it can be tested without the network.
import type { CheckResult, JudgedAttestation, VerdictStatus } from "@concordify/core"

export const EXIT_CODES: Record<VerdictStatus | "unanswered", number> = {
  Verified: 0,
  WeaklyVerified: 1,
  Mismatch: 1,
  Unverified: 1,
  Disputed: 2,
  unanswered: 3,
}

export const exitCodeOf = (result: CheckResult) => (result.answered ? EXIT_CODES[result.status] : EXIT_CODES.unanswered)

const short = (text: string) => (text.length > 16 ? `${text.slice(0, 8)}…${text.slice(-6)}` : text)

export type Labels = {
  /** A human name for an account, e.g. its role in the demo. */
  account?: (account: string) => string | undefined
  /** A name for a source hash, e.g. "the source you gave". */
  source?: (hash: string) => string | undefined
}

function line(attestation: JudgedAttestation, labels: Labels): string {
  const who = labels.account?.(attestation.attester)
  const name = `${short(attestation.attester)}${who ? ` (${who})` : ""}`
  const head = `    ${attestation.verdict.padEnd(12)} ${name.padEnd(30)} agent ${attestation.agentTokenId}  attestation ${attestation.id}`
  return attestation.counts ? head : `${head}\n      not counted: ${attestation.excludedBecause.join("; ")}`
}

export function renderReport(result: CheckResult, target: { targetChain: string; address: string }, labels: Labels = {}): string {
  const out: string[] = [`${target.address} on ${target.targetChain}`]
  if (!result.answered) {
    out.push("", "UNVERIFIED: no answer could be given, so the contract must be treated as unverified.", `  ${result.error}`)
    return out.join("\n")
  }
  out.push(`code hash ${result.codeHash}, ${result.attestationCount} attestation(s) about this code`, "")
  out.push(`${result.status.toUpperCase()}${result.sourceHash ? ` for source ${short(result.sourceHash)}` : ""}`)
  for (const group of result.bySource) {
    const name = labels.source?.(group.sourceHash)
    out.push("", `  source ${short(group.sourceHash)}${name ? ` (${name})` : ""}: ${group.status}`)
    out.push(`    matched by ${group.matchedBy.length} account(s), mismatched by ${group.mismatchedBy.length}`)
    for (const attestation of group.attestations) out.push(line(attestation, labels))
  }
  if (result.bySource.length === 0) {
    out.push(result.attestationCount === 0 ? "  nobody has attested to this code" : "  nobody has attested to this source for this code")
  }
  return out.join("\n")
}

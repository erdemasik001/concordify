import type { CheckResult } from "@concordify/core"
import { describe, expect, it } from "vitest"
import { exitCodeOf, renderReport } from "../src/report"

const target = { targetChain: "eip155:11155111", address: "0xabc" }
const answered = (status: CheckResult["status"], extra: Partial<Extract<CheckResult, { answered: true }>> = {}): CheckResult => ({
  answered: true,
  status,
  codeHash: `0x${"cc".repeat(32)}`,
  attestationCount: 0,
  bySource: [],
  ...extra,
})

describe("exitCodeOf", () => {
  it("follows the documented exit codes", () => {
    expect(exitCodeOf(answered("Verified"))).toBe(0)
    for (const status of ["WeaklyVerified", "Mismatch", "Unverified"] as const) expect(exitCodeOf(answered(status))).toBe(1)
    expect(exitCodeOf(answered("Disputed"))).toBe(2)
    expect(exitCodeOf({ answered: false, status: "Unverified", error: "down" })).toBe(3)
  })
})

describe("renderReport", () => {
  it("says plainly when no answer could be given", () => {
    expect(renderReport({ answered: false, status: "Unverified", error: "node down" }, target)).toContain("must be treated as unverified")
  })

  it("tells an unattested code from an unattested source", () => {
    expect(renderReport(answered("Unverified"), target)).toContain("nobody has attested to this code")
    expect(renderReport(answered("Unverified", { attestationCount: 2 }), target)).toContain("nobody has attested to this source")
  })

  it("names accounts and shows why an attestation does not count", () => {
    const report = renderReport(
      answered("WeaklyVerified", {
        attestationCount: 1,
        bySource: [
          {
            sourceHash: `0x${"aa".repeat(32)}`,
            status: "WeaklyVerified",
            matchedBy: ["acct"],
            mismatchedBy: [],
            attestations: [
              {
                id: 5n,
                ...target,
                codeHash: `0x${"cc".repeat(32)}`,
                sourceHash: `0x${"aa".repeat(32)}`,
                verdict: "Mismatch",
                agentRegistry: { index: 12802n, subindex: 0n },
                agentTokenId: 9n,
                evidenceUri: "",
                compiler: "",
                attester: "acct",
                timestamp: new Date(0),
                counts: false,
                excludedBecause: ["the agent's badge is not valid"],
              },
            ],
          },
        ],
      }),
      target,
      { account: () => "evil" },
    )
    expect(report).toContain("(evil)")
    expect(report).toContain("not counted: the agent's badge is not valid")
  })
})

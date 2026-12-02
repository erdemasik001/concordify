import { describe, expect, it } from "vitest"
import { BadgeServiceError, checkAccountBadges, validBadges } from "../src"

const ACCOUNT = "3ioQRXuK1gWQkwZHKvoRAR5J6upFwfY4kwnP5JnWKdMCsguj8r"
const answer = (body: unknown, status = 200) => async () => new Response(JSON.stringify(body), { status })

describe("checkAccountBadges", () => {
  it("returns only the valid badges of the account asked about", async () => {
    const fetchImpl = answer({
      network: "testnet",
      account: ACCOUNT,
      agent_count: 2,
      agents: [
        { token_id: 1, token_address: "a", badge_valid: true },
        { token_id: 2, token_address: "b", badge_valid: false },
      ],
    }) as typeof fetch
    expect((await validBadges(ACCOUNT, { fetchImpl })).map((agent) => agent.token_id)).toEqual([1])
  })

  it("fails closed on anything but a well-formed answer about this testnet account", async () => {
    const cases: (typeof fetch)[] = [
      answer({}, 500) as typeof fetch,
      answer({ network: "mainnet", account: ACCOUNT, agents: [] }) as typeof fetch,
      answer({ network: "testnet", account: "someone else", agents: [] }) as typeof fetch,
      answer({ network: "testnet", account: ACCOUNT }) as typeof fetch,
      (async () => {
        throw new Error("offline")
      }) as typeof fetch,
    ]
    for (const fetchImpl of cases) {
      await expect(checkAccountBadges(ACCOUNT, { fetchImpl })).rejects.toBeInstanceOf(BadgeServiceError)
    }
  })
})

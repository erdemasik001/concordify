import type { AddressInfo } from "node:net"
import { afterEach, describe, expect, it } from "vitest"
import { facilitatorApp } from "../src"

const servers: { close(): void }[] = []
afterEach(() => servers.splice(0).forEach((server) => server.close()))

async function start(facilitator: Parameters<typeof facilitatorApp>[0]) {
  const server = facilitatorApp(facilitator, () => {}).listen(0)
  servers.push(server)
  await new Promise((resolve) => server.once("listening", resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const calls: string[] = []
const fake = {
  getSupported: () => ({ kinds: [], extensions: [], signers: {} }),
  verify: async () => (calls.push("verify"), { isValid: true, payer: "p" }),
  settle: async () => (calls.push("settle"), { success: true, transaction: "t", network: "n" }),
} as unknown as Parameters<typeof facilitatorApp>[0]

describe("facilitator HTTP", () => {
  it("serves the three endpoints HTTPFacilitatorClient calls", async () => {
    const url = await start(fake)
    expect(await (await fetch(`${url}/supported`)).json()).toEqual({ kinds: [], extensions: [], signers: {} })
    const body = JSON.stringify({ x402Version: 2, paymentPayload: {}, paymentRequirements: {} })
    const headers = { "content-type": "application/json" }
    expect(await (await fetch(`${url}/verify`, { method: "POST", headers, body })).json()).toEqual({ isValid: true, payer: "p" })
    expect((await (await fetch(`${url}/settle`, { method: "POST", headers, body })).json()).success).toBe(true)
    expect(calls).toEqual(["verify", "settle"])
  })

  it("refuses a request without payload or requirements, without calling the scheme", async () => {
    calls.length = 0
    const url = await start(fake)
    const headers = { "content-type": "application/json" }
    for (const path of ["verify", "settle"]) {
      const response = await fetch(`${url}/${path}`, { method: "POST", headers, body: "{}" })
      expect(response.status).toBe(400)
    }
    expect(calls).toEqual([])
  })
})

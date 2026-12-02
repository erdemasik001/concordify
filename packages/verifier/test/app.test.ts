// The verifier's HTTP behaviour, with the chain, the engine, the registry, the badge service and
// the facilitator replaced by fakes. What is under test: who gets charged for what.
import type { AddressInfo } from "node:net"
import { type Attestation, BadgeServiceError, TransactionRejectedError } from "@concordify/core"
import type { Verification } from "@concordify/engine"
import { encodePaymentSignatureHeader } from "@x402/core/http"
import type { FacilitatorClient } from "@x402/core/server"
import type { PaymentRequirements } from "@x402/core/types"
import { afterEach, describe, expect, it } from "vitest"
import { createVerifierApp, payerOf, type VerifierDependencies } from "../src"

const NETWORK = "ccd:4221332d34e1694168c2a0c0b3fd0f27"
const VERIFIER = "39EdqFduh27wpJrrBXAmF8PkqXiBCaM1TvbQfUjqGmaGz4xxfU"
const REQUESTER = "3ioQRXuK1gWQkwZHKvoRAR5J6upFwfY4kwnP5JnWKdMCsguj8r"
const STRANGER = "3tsTqm5PPMDgQdE6Dt4p86kTqbhKynaHJpUL1un7WXMfe48FhL"
const SPONSOR = "3SqVXMKbU2Zyrv1ZHS7pcdsbTJaTN7TV84jToFovtjSCNS2JJT"
const CODE = "0x6080" as const
const CODE_HASH = "0x52a63e0e4ad7c4bd9b2e5c7b34b7c8ae38f4ba9d6c7ff7c5ac3b0e3c0e3a2e38" as const

const body = {
  chain_id: "eip155:11155111",
  address: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
  source: {
    compilerVersion: "0.8.17+commit.8df45f5f",
    contract: "contracts/A.sol:A",
    input: { language: "Solidity", sources: { "contracts/A.sol": { content: "contract A {}" } } },
  },
}

type Fake = {
  deps: VerifierDependencies
  settled: string[]
  attested: unknown[]
  verified: number
}

function fakes(overrides: Partial<VerifierDependencies> = {}): Fake {
  const fake: Fake = { settled: [], attested: [], verified: 0, deps: undefined as never }
  const facilitator: FacilitatorClient = {
    async getSupported() {
      return {
        kinds: [{ x402Version: 2, scheme: "exact", network: NETWORK, extra: { feePayer: SPONSOR } }],
        extensions: [],
        signers: { "ccd:*": [SPONSOR] },
      }
    },
    async verify(payload) {
      fake.verified++
      const sender = (payload.payload as { signedTransaction?: { header?: { sender?: string } } }).signedTransaction?.header?.sender
      return { isValid: true, payer: sender }
    },
    async settle(payload) {
      const sender = (payload.payload as { signedTransaction: { header: { sender: string } } }).signedTransaction.header.sender
      fake.settled.push(sender)
      return { success: true, transaction: `tx-${fake.settled.length}`, network: NETWORK, payer: sender }
    },
  } as FacilitatorClient
  const verification: Verification = {
    verdict: "full_match",
    codeHash: "0x0" as never,
    details: { engine: "test", engineVersion: "0", durationMs: 1 },
  }
  fake.deps = {
    paymentNetwork: NETWORK,
    facilitator,
    account: VERIFIER,
    agent: { registry: { index: 12802n, subindex: 0n }, tokenId: 1623n },
    priceMicroCcd: 1_000_000n,
    readCode: async () => CODE,
    verifySource: async () => verification,
    attestationsFor: async () => [],
    attest: async (input) => {
      fake.attested.push(input)
      return { hash: "attest-tx", id: 7n }
    },
    hasValidBadge: async (account) => account === REQUESTER,
    log: () => {},
    ...overrides,
  }
  // The engine hashes the code it reads; the fake must agree with the app's own hash of CODE.
  const realVerify = fake.deps.verifySource
  fake.deps.verifySource = async (input) => {
    const result = await realVerify(input)
    const { keccak256 } = await import("viem")
    return { ...result, codeHash: result.codeHash === ("0x0" as never) ? keccak256(CODE) : result.codeHash }
  }
  return fake
}

const servers: { close(): void }[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

async function start(fake: Fake): Promise<string> {
  const app = createVerifierApp(fake.deps)
  const server = app.listen(0)
  servers.push(server)
  await new Promise((resolve) => server.once("listening", resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

const post = (url: string, headers: Record<string, string> = {}, payload: unknown = body) =>
  fetch(`${url}/verify`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(payload) })

/** Answers the 402 the way a client would, with a payment from `payer`. */
async function paid(url: string, payer: string, payload: unknown = body) {
  const unpaid = await post(url, {}, payload)
  expect(unpaid.status).toBe(402)
  const required = JSON.parse(Buffer.from(unpaid.headers.get("payment-required") ?? "", "base64").toString()) as {
    accepts: PaymentRequirements[]
    resource: unknown
  }
  const signature = encodePaymentSignatureHeader({
    x402Version: 2,
    resource: required.resource as never,
    accepted: required.accepts[0] as PaymentRequirements,
    payload: { signedTransaction: { header: { sender: payer } } },
  })
  return post(url, { "PAYMENT-SIGNATURE": signature }, payload)
}

describe("POST /verify", () => {
  it("asks for 1 CCD to the verifier's account, sponsored by the facilitator", async () => {
    const url = await start(fakes())
    const response = await post(url)
    expect(response.status).toBe(402)
    const required = JSON.parse(Buffer.from(response.headers.get("payment-required") ?? "", "base64").toString())
    expect(required.accepts).toEqual([
      expect.objectContaining({
        scheme: "exact",
        network: NETWORK,
        amount: "1000000",
        asset: "CCD",
        payTo: VERIFIER,
        extra: { feePayer: SPONSOR },
      }),
    ])
  })

  it("verifies, attests, then settles for a requester with a badge", async () => {
    const fake = fakes()
    const url = await start(fake)
    const response = await paid(url, REQUESTER)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      verdict: "FullMatch",
      address: "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e",
      attestation_id: "7",
      attest_tx: "attest-tx",
      cached: false,
    })
    expect(fake.attested).toEqual([
      expect.objectContaining({
        targetChain: "eip155:11155111",
        address: "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e",
        verdict: "FullMatch",
        compiler: "solc 0.8.17+commit.8df45f5f",
      }),
    ])
    expect(fake.settled).toEqual([REQUESTER])
    expect(response.headers.get("payment-response")).not.toBeNull()
  })

  it("refuses a payer without a badge and does not charge it", async () => {
    const fake = fakes()
    const url = await start(fake)
    const response = await paid(url, STRANGER)
    expect(response.status).toBe(403)
    expect((await response.json()).error).toBe("requester_not_verified")
    expect(fake.attested).toEqual([])
    expect(fake.settled).toEqual([])
  })

  it("fails closed when the badge service cannot be asked", async () => {
    const fake = fakes({
      hasValidBadge: async () => {
        throw new BadgeServiceError("down")
      },
    })
    const url = await start(fake)
    const response = await paid(url, REQUESTER)
    expect(response.status).toBe(503)
    expect(fake.attested).toEqual([])
    expect(fake.settled).toEqual([])
  })

  it("answers from its own earlier attestation without asking for payment", async () => {
    const { sourceHash } = await import("@concordify/core")
    const { keccak256 } = await import("viem")
    const mine: Attestation = {
      id: 3n,
      targetChain: "eip155:11155111",
      address: "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e",
      codeHash: keccak256(CODE) as never,
      sourceHash: sourceHash(body.source),
      verdict: "FullMatch",
      agentRegistry: { index: 12802n, subindex: 0n },
      agentTokenId: 1623n,
      evidenceUri: "",
      compiler: "",
      attester: VERIFIER,
      timestamp: new Date(0),
    }
    const fake = fakes({ attestationsFor: async () => [mine] })
    const url = await start(fake)
    const response = await post(url)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ attestation_id: "3", cached: true })
    expect(fake.verified).toBe(0)
  })

  it("does not serve another verifier's attestation as its own", async () => {
    const { sourceHash } = await import("@concordify/core")
    const { keccak256 } = await import("viem")
    const theirs = {
      id: 3n,
      codeHash: keccak256(CODE),
      sourceHash: sourceHash(body.source),
      attester: STRANGER,
    } as unknown as Attestation
    const url = await start(fakes({ attestationsFor: async () => [theirs] }))
    expect((await post(url)).status).toBe(402)
  })

  it("does not attest or charge when the engine cannot reach a verdict", async () => {
    const fake = fakes({
      verifySource: async () => ({
        verdict: "error",
        codeHash: "0x0" as never,
        details: { engine: "test", engineVersion: "0", durationMs: 1, message: "solc is unavailable" },
      }),
    })
    const url = await start(fake)
    const response = await paid(url, REQUESTER)
    expect(response.status).toBe(503)
    expect(fake.attested).toEqual([])
    expect(fake.settled).toEqual([])
  })

  it("does not charge when the registry rejects the attestation", async () => {
    const fake = fakes({
      attest: async () => {
        throw new TransactionRejectedError("tx", { rejectReason: -8 })
      },
    })
    const url = await start(fake)
    expect((await paid(url, REQUESTER)).status).toBe(409)
    expect(fake.settled).toEqual([])
  })

  it("fails closed, before asking for payment, when the chain cannot be read", async () => {
    const fake = fakes({
      readCode: async () => {
        throw new Error("RPC down")
      },
    })
    const url = await start(fake)
    expect((await post(url)).status).toBe(503)
  })

  it("rejects a malformed request before asking for payment", async () => {
    const url = await start(fakes())
    for (const payload of [
      { ...body, chain_id: 1 },
      { ...body, address: "0x1234" },
      { ...body, source: { ...body.source, compilerVersion: "latest" } },
      { ...body, source: { ...body.source, contract: "A" } },
      { ...body, source: { ...body.source, input: { language: "Vyper", sources: {} } } },
    ]) {
      const response = await post(url, {}, payload)
      expect(response.status, JSON.stringify(payload).slice(0, 80)).toBe(400)
    }
  })

  it("limits each requester to its hourly quota, without charging the refused requests", async () => {
    const fake = fakes({ rateLimit: { perHour: 2 } })
    const url = await start(fake)
    expect((await paid(url, REQUESTER)).status).toBe(200)
    expect((await paid(url, REQUESTER)).status).toBe(200)
    expect((await paid(url, REQUESTER)).status).toBe(429)
    expect(fake.settled).toEqual([REQUESTER, REQUESTER])
  })
})

describe("payerOf", () => {
  it("reads the sender of the signed transaction", () => {
    const header = encodePaymentSignatureHeader({
      x402Version: 2,
      accepted: {} as PaymentRequirements,
      payload: { signedTransaction: { header: { sender: REQUESTER } } },
    })
    expect(payerOf(header)).toBe(REQUESTER)
  })

  it("answers undefined for a missing, malformed or senderless header", () => {
    expect(payerOf(undefined)).toBeUndefined()
    expect(payerOf("not base64 !")).toBeUndefined()
    expect(payerOf(encodePaymentSignatureHeader({ x402Version: 2, accepted: {} as PaymentRequirements, payload: {} }))).toBeUndefined()
  })
})

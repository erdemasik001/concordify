// A self-hosted x402 facilitator for Concordium testnet. It checks a payer's partially signed
// transfer, adds the sponsor's signature, submits it, and waits until it is finalized. The sponsor
// pays the transaction fee, so payers need no CCD beyond the price.
//
// Serves the three endpoints `HTTPFacilitatorClient` from @x402/core calls:
//   GET  /supported   what this facilitator can settle, including the sponsor (fee payer)
//   POST /verify      { x402Version, paymentPayload, paymentRequirements } → VerifyResponse
//   POST /settle      same body → SettleResponse
import { type Wallet, TESTNET_CAIP2 } from "@concordify/core"
import { toConcordiumFacilitatorSigner } from "@x402/concordium"
import { ExactConcordiumScheme } from "@x402/concordium/exact/facilitator"
import { x402Facilitator } from "@x402/core/facilitator"
import type { Network, PaymentPayload, PaymentRequirements } from "@x402/core/types"
import express, { type Express } from "express"

export type FacilitatorOptions = {
  /** The account that sponsors payments. It may never be the payer or the payee. */
  sponsor: Wallet
  grpc?: { host: string; port: number; useTls?: boolean }
}

export function createFacilitator({ sponsor, grpc }: FacilitatorOptions): x402Facilitator {
  const network = TESTNET_CAIP2 as Network
  const signer = toConcordiumFacilitatorSigner(sponsor.address.address, sponsor.signer, {
    host: grpc?.host ?? "grpc.testnet.concordium.com",
    port: grpc?.port ?? 20000,
    useTls: grpc?.useTls ?? true,
    network,
  })
  return new x402Facilitator().register(network, new ExactConcordiumScheme({ signer }))
}

type Settlement = Pick<x402Facilitator, "getSupported" | "verify" | "settle">

/** The HTTP face of a facilitator. Logs every decision; never logs request bodies. */
export function facilitatorApp(facilitator: Settlement, log: (line: string) => void = console.log): Express {
  const app = express()
  app.use(express.json({ limit: "64kb" }))

  app.get("/supported", (_request, response) => {
    response.json(facilitator.getSupported())
  })

  const body = (request: express.Request) => {
    const { paymentPayload, paymentRequirements } = (request.body ?? {}) as {
      paymentPayload?: PaymentPayload
      paymentRequirements?: PaymentRequirements
    }
    if (typeof paymentPayload !== "object" || typeof paymentRequirements !== "object") return undefined
    return { paymentPayload, paymentRequirements }
  }

  app.post("/verify", async (request, response) => {
    const input = body(request)
    if (input === undefined) {
      response.status(400).json({ isValid: false, invalidReason: "invalid_request" })
      return
    }
    try {
      const result = await facilitator.verify(input.paymentPayload, input.paymentRequirements)
      log(`verify  ${result.isValid ? "valid" : `invalid (${result.invalidReason})`}  payer ${result.payer ?? "?"}`)
      response.json(result)
    } catch (error) {
      log(`verify  error: ${error instanceof Error ? error.message : error}`)
      response.status(500).json({ isValid: false, invalidReason: "unexpected_verify_error" })
    }
  })

  app.post("/settle", async (request, response) => {
    const input = body(request)
    if (input === undefined) {
      response.status(400).json({ success: false, errorReason: "invalid_request", transaction: "", network: "" })
      return
    }
    try {
      const result = await facilitator.settle(input.paymentPayload, input.paymentRequirements)
      log(`settle  ${result.success ? `ok ${result.transaction}` : `failed (${result.errorReason})`}  payer ${result.payer ?? "?"}`)
      response.json(result)
    } catch (error) {
      log(`settle  error: ${error instanceof Error ? error.message : error}`)
      response.status(500).json({ success: false, errorReason: "unexpected_settle_error", transaction: "", network: "" })
    }
  })

  return app
}

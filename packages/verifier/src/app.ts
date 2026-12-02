// The verifier's HTTP service.
//
//   POST /verify  { chain_id, address, source }
//
// 1. The request is checked before anything is spent on it (400).
// 2. If this verifier already attested to this source for this code, its record is returned free.
// 3. Otherwise the x402 paywall answers 402 with the price, until the request carries a payment
//    that the facilitator has verified.
// 4. The payer must own an agent with a valid Verified by Concordium badge (403), and stay within
//    the rate limit (429).
// 5. The source is rebuilt and compared with the deployed code; the verdict is attested on chain.
// 6. Only then is the payment settled. Any answer of 400 or above cancels the settlement, so a
//    refused or failed request is never charged.
import {
  type AttestedVerdict,
  type Attestation,
  BadgeServiceError,
  canonicalAddress,
  explorerUrl,
  type Hash,
  type InstanceRef,
  sourceHash,
  TransactionRejectedError,
} from "@concordify/core"
import { type Verification, Verdict } from "@concordify/engine"
import { ExactConcordiumScheme } from "@x402/concordium/exact/server"
import { decodePaymentSignatureHeader } from "@x402/core/http"
import type { FacilitatorClient } from "@x402/core/server"
import type { Network } from "@x402/core/types"
import { paymentMiddleware, x402ResourceServer } from "@x402/express"
import express, { type Express, type NextFunction, type Request, type Response } from "express"
import { type Hex, keccak256 } from "viem"
import { RateLimiter } from "./rateLimiter"
import { BadRequestError, parseVerifyRequest, type VerifyRequest } from "./request"

export type VerifierDependencies = {
  /** CAIP-2 id of the Concordium network payments are made on. */
  paymentNetwork: string
  facilitator: FacilitatorClient
  /** The verifier's own account: it is paid, and it signs attestations. */
  account: string
  agent: { registry: InstanceRef; tokenId: bigint }
  /** Price of one verification in microCCD. */
  priceMicroCcd: bigint
  readCode(target: { chainId: bigint; address: Hex }): Promise<Hex>
  verifySource(input: { target: { chainId: bigint; address: Hex }; bundle: VerifyRequest["source"] }): Promise<Verification>
  /** Attestations already recorded for this code, by anyone. */
  attestationsFor(target: { targetChain: string; address: string; codeHash: Hash }): Promise<Attestation[]>
  attest(input: {
    targetChain: string
    address: string
    codeHash: Hash
    sourceHash: Hash
    verdict: AttestedVerdict
    compiler: string
  }): Promise<{ hash: string; id: bigint }>
  /** Whether this account owns an agent whose badge is valid. Throws if it cannot be told. */
  hasValidBadge(account: string): Promise<boolean>
  rateLimit?: { perHour: number; now?: () => number }
  log?: (line: string) => void
}

/** The engine's verdicts, as the registry spells them. `error` is never attested. */
const ATTESTED: Partial<Record<Verdict, AttestedVerdict>> = {
  [Verdict.FullMatch]: "FullMatch",
  [Verdict.PartialMatch]: "PartialMatch",
  [Verdict.Mismatch]: "Mismatch",
}

type Prepared = { request: VerifyRequest; codeHash: Hash; sourceHash: Hash }
type Locals = { prepared: Prepared }

export function attestationAnswer(attestation: Attestation, extra: Record<string, unknown> = {}) {
  return {
    verdict: attestation.verdict,
    target_chain: attestation.targetChain,
    address: attestation.address,
    code_hash: attestation.codeHash,
    source_hash: attestation.sourceHash,
    attestation_id: attestation.id.toString(),
    attester: attestation.attester,
    agent_token_id: attestation.agentTokenId.toString(),
    recorded_at: attestation.timestamp.toISOString(),
    ...extra,
  }
}

/**
 * The payer of a payment the facilitator has verified, read from its `PAYMENT-SIGNATURE` header:
 * the sender in the signed transaction's header, which is the account whose signature the
 * facilitator checked against the chain. (The package README also shows a top-level `sender`; the
 * client in @x402/concordium 2.33.0 does not send one.)
 */
export function payerOf(header: string | undefined): string | undefined {
  if (header === undefined) return undefined
  try {
    const payload = decodePaymentSignatureHeader(header).payload as {
      signedTransaction?: { header?: { sender?: unknown } }
    }
    const sender = payload.signedTransaction?.header?.sender
    return typeof sender === "string" && sender.length > 0 ? sender : undefined
  } catch {
    return undefined
  }
}

export function createVerifierApp(deps: VerifierDependencies): Express {
  const log = deps.log ?? console.log
  const limiter = new RateLimiter(deps.rateLimit?.perHour ?? 30, 3_600_000, deps.rateLimit?.now)
  const network = deps.paymentNetwork as Network

  const resourceServer = new x402ResourceServer(deps.facilitator).register(network, new ExactConcordiumScheme())
  const paywall = paymentMiddleware(
    {
      "POST /verify": {
        accepts: {
          scheme: "exact",
          network,
          payTo: deps.account,
          price: { amount: deps.priceMicroCcd.toString(), asset: "CCD" },
          maxTimeoutSeconds: 300,
        },
        description: "Rebuild a contract's claimed source, compare it with the deployed code, and attest the verdict on Concordium.",
        mimeType: "application/json",
      },
    },
    resourceServer,
  )

  const fail = (response: Response, status: number, error: string, message: string) => {
    response.status(status).json({ error, message })
  }

  /** Steps 1 and 2: validate, hash, and answer from this verifier's own record if it has one. */
  const prepare = async (request: Request, response: Response<unknown, Locals>, next: NextFunction) => {
    let parsed: VerifyRequest
    try {
      parsed = parseVerifyRequest(request.body)
    } catch (error) {
      if (error instanceof BadRequestError) return fail(response, 400, "bad_request", error.message)
      throw error
    }
    let codeHash: Hash
    let existing: Attestation[]
    try {
      codeHash = keccak256(await deps.readCode({ chainId: parsed.chainId, address: parsed.address })) as Hash
      existing = await deps.attestationsFor({ targetChain: parsed.targetChain, address: parsed.address, codeHash })
    } catch (error) {
      log(`prepare  unavailable: ${error instanceof Error ? error.message : error}`)
      return fail(response, 503, "unavailable", "The chain or the registry cannot be read right now. Nothing was charged.")
    }
    const prepared = { request: parsed, codeHash, sourceHash: sourceHash(parsed.source) }
    const mine = existing.find((a) => a.attester === deps.account && a.sourceHash === prepared.sourceHash)
    if (mine !== undefined) {
      log(`cache    ${parsed.address} attestation ${mine.id}`)
      response.json(attestationAnswer(mine, { cached: true }))
      return
    }
    response.locals.prepared = prepared
    next()
  }

  /** Steps 4 to 6, once the paywall has let a verified payment through. */
  const handle = async (request: Request, response: Response<unknown, Locals>) => {
    const { request: parsed, codeHash, sourceHash: bundleHash } = response.locals.prepared
    const payer = payerOf(request.header("payment-signature"))
    if (payer === undefined) return fail(response, 400, "bad_payment", "The payment does not name its payer.")

    try {
      if (!(await deps.hasValidBadge(payer))) {
        log(`refuse   ${payer}: no valid badge`)
        return fail(response, 403, "requester_not_verified", "The paying account owns no agent with a valid Verified by Concordium badge. Nothing was charged.")
      }
    } catch (error) {
      if (!(error instanceof BadgeServiceError)) throw error
      log(`refuse   ${payer}: ${error.message}`)
      return fail(response, 503, "badge_service_unavailable", "The requester's badge cannot be checked right now. Nothing was charged.")
    }
    if (!limiter.take(payer)) {
      return fail(response, 429, "rate_limited", `At most ${limiter.limit} verifications per hour per requester. Nothing was charged.`)
    }

    let verification: Verification
    try {
      verification = await deps.verifySource({ target: { chainId: parsed.chainId, address: parsed.address }, bundle: parsed.source })
    } catch (error) {
      log(`verify   unavailable: ${error instanceof Error ? error.message : error}`)
      return fail(response, 503, "unavailable", "The deployed code cannot be read right now. Nothing was charged.")
    }
    if (verification.codeHash !== codeHash) {
      return fail(response, 409, "code_changed", "The deployed code changed during verification. Nothing was charged.")
    }
    const verdict = ATTESTED[verification.verdict]
    if (verdict === undefined) {
      // A problem on this verifier's side. Attesting it would block this verifier from ever
      // attesting the real answer for this claim, since attestations are final.
      return fail(response, 503, "verifier_error", `${verification.details.message ?? "The verifier could not reach a verdict."} Nothing was charged.`)
    }

    let attested: { hash: string; id: bigint }
    try {
      attested = await deps.attest({
        targetChain: parsed.targetChain,
        address: canonicalAddress(parsed.targetChain, parsed.address),
        codeHash,
        sourceHash: bundleHash,
        verdict,
        compiler: `solc ${parsed.source.compilerVersion}`,
      })
    } catch (error) {
      log(`attest   failed: ${error instanceof Error ? error.message : error}`)
      const status = error instanceof TransactionRejectedError ? 409 : 503
      return fail(response, status, "attestation_failed", "The attestation could not be recorded. Nothing was charged.")
    }
    log(`attest   ${parsed.address} ${verdict} id ${attested.id} for ${payer}`)
    response.json({
      verdict,
      target_chain: parsed.targetChain,
      address: parsed.address,
      code_hash: codeHash,
      source_hash: bundleHash,
      attestation_id: attested.id.toString(),
      attester: deps.account,
      agent_token_id: deps.agent.tokenId.toString(),
      attest_tx: attested.hash,
      explorer_url: explorerUrl.transaction(attested.hash),
      ...(verification.details.message !== undefined && { message: verification.details.message }),
      cached: false,
    })
  }

  const app = express()
  app.use(express.json({ limit: "4mb" }))
  app.get("/", (_request, response) => {
    response.json({ service: "concordify-verifier", account: deps.account, agent_token_id: deps.agent.tokenId.toString() })
  })
  app.post("/verify", prepare, paywall, handle)
  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    log(`error    ${error instanceof Error ? error.stack : error}`)
    if (!response.headersSent) fail(response, 500, "internal_error", "Unexpected error. Nothing was charged.")
  })
  return app
}

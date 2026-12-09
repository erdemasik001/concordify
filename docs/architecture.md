# Architecture

## Packages

| Path | What it is |
|---|---|
| `contracts/attestation-registry` | Rust smart contract, `concordium-std` 11. An append-only log of attestations, with two indexes (by target code, by agent). One attestation per (account, chain, address, code hash, source hash). |
| `packages/engine` | Pre-existing (from Arkify). Fetches deployed bytecode over JSON-RPC, compiles with the exact official solc-js release (checked by SHA-256), and compares the two with immutables and the metadata trailer handled. |
| `packages/core` | Testnet connection (refuses any other network), wallet loading, registry reads and writes, Agent Registry and badge client, source hashing, `computeVerdict`, `checkContract`. |
| `packages/facilitator` | Self-hosted x402 facilitator: `/supported`, `/verify`, `/settle`. Fees are paid by the `sponsor` account. |
| `packages/verifier` | The verifier agent's HTTP service: `POST /verify` behind an x402 paywall. |
| `packages/requester` | The demo consumer agent and its gate. |
| `packages/cli` | `concordify check`. |
| `scripts/` | Deploying, registering agents, binding the Ethereum key, the spike, and e2e. |

## One paid verification

```mermaid
sequenceDiagram
  participant R as Requester agent
  participant V as Verifier agent
  participant F as Facilitator
  participant E as Sepolia
  participant C as Concordium testnet
  R->>V: POST /verify {chain_id, address, source}
  V->>E: eth_getCode (code hash)
  V->>C: attestationsFor(code): did I already attest this source?
  alt already attested
    V-->>R: 200, my earlier attestation (free)
  else
    V-->>R: 402, 1 CCD to the verifier, fee payer = facilitator
    R->>V: POST /verify + PAYMENT-SIGNATURE (sender-signed, sponsored transfer)
    V->>F: /verify payment
    V->>C: payer's badge valid? (else 403, not charged)
    V->>E: rebuild with solc, compare runtime bytecode
    V->>C: attest(verdict) as the verifier's account
    V->>F: /settle: facilitator adds sponsor signature, submits, waits for finality
    V-->>R: 200 {verdict, attest_tx} + PAYMENT-RESPONSE
  end
```

Settlement happens after the handler answers, and the x402 Express middleware cancels it for any
answer of 400 or above. A refused or failed request (bad request, no badge, rate limit, engine
error, rejected attestation) is never charged. A verifier-side engine error is never attested:
attestations are final, and attesting the error would stop that verifier from ever attesting the
real answer.

## Reading a verdict

`checkContract` reads the code hash on Sepolia and the attestations about it on Concordium. For every
agent named in a trusted registry it looks up the owner and status (`agent_of`), the owner's valid
badges (badge REST API) and the owner's identity credentials (gRPC `getAccountInfo`). Then
`computeVerdict` applies rules (a) to (e) and counts distinct accounts per source. Any failed lookup
makes the answer Unverified with `answered: false`, because skipping one attester could hide a
mismatch.

## Identities

| Role | Concordium | Agent | Other |
|---|---|---|---|
| `owner` | deployer, registry admin | none | |
| `verifier-a` | payee, attester | token 1623 | |
| `verifier-b` | payee, attester | token 2155 | |
| `requester` | payer | token 1624 | Sepolia `0x8eE356EE5935Ad4D65d3cEB94782f16Aa1B35aF1`, bound via CIS-8 |
| `sponsor` | facilitator fee payer | none | |

Agent Cards are served from the `agent-cards` branch. A card contains its own URL, so its URL cannot
name the commit that adds it; the SHA-256 pinned on chain keeps the bytes fixed.

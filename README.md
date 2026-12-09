# Concordify

**Concordium proves who an agent is. Concordify proves what the contract that agent is about to touch
actually is, and who vouches for that.**

An AI agent about to call a smart contract usually trusts a "verified source" badge on a block
explorer. That badge comes from one operator's database. If the operator is wrong or compromised,
the agent signs against code it has never seen.

Concordify replaces that single operator with a network of verifier agents. Before touching a
contract, an agent pays them over x402 to rebuild the claimed source and compare it with the code on
chain. Each verifier is a registered agent in Concordium's Agent Registry with a Verified by
Concordium badge, backed by a Concordium ID credential. Every verdict is written to an append-only
contract on Concordium under the verifier's account, so a verifier that lies leaves a permanent
record tied to an accountable identity.

Built for the Encode Club × Concordium Trusted Agents Hackathon. Runs on Concordium **testnet**,
and checks contracts on Ethereum **Sepolia**.

**Demo video (2:51): https://youtu.be/VMP4bOjIdqg**

## Why trust the verifiers?

The idea of independent verifiers who rebuild source code comes from two earlier projects by the
same author. What is new here is the answer to "why should I trust a verifier?":

| Project | Why a verifier stays honest |
|---|---|
| Sorofy (Stellar) | Money: stake that can be slashed |
| Arkify (Arkiv) | Choice: each reader picks whom to trust |
| **Concordify (Concordium)** | **Accountability: every verifier is a badged agent whose owner account holds a Concordium ID credential. Its attestations are permanent and signed by that account.** |

## How it works

```mermaid
flowchart LR
  R[Requester agent<br/>bound to its Ethereum key via CIS-8] -- "1. POST /verify" --> V[Verifier agents<br/>badged, CIS-8004]
  V -- "2. 402: pay 1 CCD" --> R
  R -- "3. x402 payment, fee sponsored" --> F[Facilitator]
  F -- settle --> V
  V -- "4. eth_getCode + solc rebuild" --> S[(Sepolia)]
  V -- "5. attest()" --> REG[(Attestation registry<br/>Concordium testnet &lt;13198,0&gt;)]
  REG --> D{computeVerdict}
  AR[(Agent Registry CIS-8004<br/>+ badge service)] --> D
  ID[(Account credentials)] --> D
  D -- "6. Verified / Disputed / Mismatch / Unverified" --> R
```

1. The **requester** wants to call a contract. It asks Concordify for a verdict first.
2. If there is none yet, it pays one or more **verifiers** over **x402** (1 CCD each). A
   **facilitator** checks the payment and sponsors the fee.
3. Each verifier rebuilds the source with the exact solc release, compares it with the code deployed
   on Sepolia, and writes the verdict to the **attestation registry**, an append-only contract on
   Concordium. Payment is only taken after the attestation is recorded; a refused or failed request
   is never charged.
4. **`computeVerdict`** counts an attestation only if all of these hold:
   - (a) the attester owns the agent it names;
   - (b) the agent is active;
   - (c) its badge is valid;
   - (d) the owner holds an unexpired credential from a trusted identity provider;
   - (e) the agent registry is trusted.

   Counting is per distinct account.

   | Status | When |
   |---|---|
   | **Verified** | Two or more accounts say the source matches, and none says it does not |
   | **Disputed** | Accounts disagree about the same source |
   | **WeaklyVerified** | Exactly one account says it matches |
   | **Mismatch** | Only "does not match" |
   | **Unverified** | Nothing that counts |

   If any lookup fails, the answer is Unverified, never a verdict built from partial facts.
5. The requester's **gate** touches the contract only on Verified.

## Concordium components used

| Component | How Concordify uses it |
|---|---|
| **Agent Registry (CIS-8004)** | Every verifier and the requester is a registered agent. Ownership and Active status are checked for every attestation at read time. |
| **Verified by Concordium badge** | Each agent's card is built with the registry's card builder and pinned on chain by its SHA-256. A badge must be valid for an attestation to count, and for a requester to be served at all. |
| **Concordium ID (identity credentials)** | The verdict requires the attester's owner account to hold an unexpired credential from a trusted identity provider (`--trusted-idp` restricts which). |
| **CIS-8 external keys** | The requester's Sepolia address is bound to its Concordium account and named as its agent's `Cis8` external reference. Anyone on Ethereum can go from the address to the accountable agent. |
| **x402 on Concordium, with sponsored transactions** | Verifiers charge per check with `@x402/concordium`. Our self-hosted facilitator pays the fees, so a requester needs only the price. |
| **Our own smart contract** | `contracts/attestation-registry` (Rust, `concordium-std` 11): append-only, with one attestation per account, source and code. It is a verifiable build, with a source link embedded in the deployed module. |
| **Agent Registry MCP server and REST API** | Used to build every registry transaction and to check badges. |

## Try it

Requirements: Node 22+ and pnpm. The contract also needs Rust with `wasm32v1-none`,
`cargo-concordium` 5, and Docker for verifiable builds.

```bash
pnpm install
pnpm test           # 68 offline tests: verdict rules, fail-closed paths, "never charged" paths, encodings
pnpm test:contract  # the registry contract on a simulated chain
pnpm test:network   # the engine rebuilds real Sepolia contracts and compares them with the chain
pnpm e2e            # the demo scenarios against what is on chain now (read-only)
```

Check any Sepolia contract against the attestations on chain. No wallet is needed:

```bash
pnpm concordify check 11155111 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e                     # Verified
pnpm concordify check 11155111 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e --source tampered   # Mismatch
pnpm concordify check 11155111 0xcA11bde05977b3631167028862bE2a173976CA11                     # Unverified
```

Exit codes: 0 Verified, 1 not verified, 2 Disputed, 3 no answer could be given.

The same checks in a browser, also without a wallet:

```bash
pnpm web            # the Concordify explorer on http://localhost:4300
```

The explorer shows each contract's verdict, every attestation behind it with the reasons any
attestation does not count, the latest attestations in the registry, and the accountable agents
with their live badge status. Its API is read-only and calls the same `checkContract` as the CLI.

Run the whole paid flow. This needs funded testnet wallets in `.secrets/`; see `.env.example`.

```bash
pnpm facilitator                                  # x402 facilitator, fees paid by `sponsor`
pnpm verifier --name verifier-a --port 4101       # verifier agents
pnpm verifier --name verifier-b --port 4102
pnpm requester --address 0x… --verifier http://localhost:4101 --verifier http://localhost:4102
```

## Verify this without us

Nothing in the verdict depends on trusting this repository or its authors.

- **The registry contract:** instance [`<13198,0>`](https://ccdexplorer.io/testnet/instance/13198/0) on
  Concordium testnet. Its module embeds its schema and a link to its source. Run
  `cargo concordium verify-build --module contracts/artifacts/attestation_registry.wasm.v1` to
  download the source and rebuild it in Concordium's verifiable build image.
- **Every attestation** is an `Attested` event on chain, readable through the views
  `attestationsFor`, `attestationsByAgent` and `getAttestation`.
- **Every attester's badge:**
  `curl "https://agent-registry-mcp.concordium.com/v1/check-badge/<account>?network=testnet"`.
- **Every verdict can be recomputed:** `pnpm concordify check … --json` prints each attestation, and
  for any it does not count, why not.

## Evidence

Every claim above is tied to a command or a testnet transaction in
[`docs/evidence.md`](docs/evidence.md). Where Concordium's tools or docs differed from what we
expected, it is written down in [`docs/friction.md`](docs/friction.md). The design is described in
[`docs/architecture.md`](docs/architecture.md), and the way forward in
[`docs/path-to-production.md`](docs/path-to-production.md).

## Limits

- **Testnet identities are fictional.** The testnet identity provider accepts made-up data. The
  mechanism is the same on mainnet, where the credential means a real identity check.
- **Accounts are counted, not people.** A person can hold several accounts, and accounts from one
  identity cannot be linked on chain. Concordify gives accountability, not full Sybil resistance.
- **One dishonest verifier can block a Verified verdict** by attesting a mismatch, because Disputed
  wins. That is deliberate: a dispute is surfaced, and the liar is on record. Disputes are not yet
  resolved automatically.
- **EVM only, Solidity only.** No Vyper, and proxies are not resolved: the code at the address is
  what gets checked.
- **The price does not cover the cost.** An attestation costs the verifier about 21 testnet CCD; the
  price is 1 CCD. See the fee model in the path to production.
- **No hosted services.** The verifiers, the facilitator and the explorer run locally for the demo.

## Pre-existing work

`packages/engine` existed before the hackathon. It is the EVM verification engine of
[Arkify](https://github.com/erdemasik001/arkify), copied from commit
[`b70128b`](https://github.com/erdemasik001/arkify/commit/b70128b69e4aab4d237513ab152e9e20460c57f6)
with these changes:

- `src/types.ts` and `test/sourcify.ts` are new. In Arkify the engine took its types and its
  Sourcify helper from Arkify's core package, which is not part of this repository.
- `src/brotli.ts` was removed; it served Arkify's storage format.
- Imports, the package name and the solc cache environment variable were renamed.

The explorer's design in `apps/web/static` was also there before the hackathon. `app.css`, the
fonts, the logo, the page shell and the small helpers in `app.js` (escaping, icons, routing, mobile
menu) come from the explorer of [Sorofy](https://github.com/erdemasik001/Sorofy), by the same author,
at commit [`d0dd356`](https://github.com/erdemasik001/Sorofy/commit/d0dd356652de1af2540c79d2301ad4902cadbe6a)
(`crates/api/static`). The views, their content and the API server behind them are new.

Everything else in this repository was written during the hackathon, from 2 December 2026 on. The
verdict logic takes only its ideas from Arkify; it was rewritten, not copied.

## AI assistance

The code, tests and documentation were written with Claude Code (Anthropic) in pair-programming
sessions. The human author set the design, approved every phase plan, created and funded the testnet
accounts, and reviewed the results. Commits made with the assistant carry a `Co-Authored-By` line.

## License

MIT

# Path to production

What it takes to go from this testnet demo to a service that agents rely on with real money.

## 1. Move to mainnet registries

- Deploy the attestation registry to mainnet. The contract is unchanged; it is already a verifiable
  build with an embedded source link.
- Point verifiers and readers at the mainnet Agent Registry (CIS-8004 `<10082,0>`) and CIS-8
  (`<10081,0>`).
- On mainnet, the identity check behind every verifier is a real one. The Concordium ID credential
  that `computeVerdict` requires then means that a verified person or company answers for the
  verifier.

## 2. Verifier onboarding

- **Require more than a badge.** Verifier operators onboard through Concordium's Verify & Access
  with KYB for companies and liveness for individuals. Readers can then narrow `--trusted-idp` to
  the identity providers they accept.
- **Publish a trusted verifier list** as a policy, not as code. Any reader can still bring their own.
- **Count identities, not just accounts.** Today Concordify counts distinct accounts, and one person
  can hold several. Concordium ID supports zero-knowledge proofs about a credential's attributes. If
  verifiers could prove that they rest on different identities without revealing them, most of the
  remaining Sybil gap would close. Whether Concordium's proofs can express this is an open question
  for the Concordium team.

## 3. Wallet and explorer integration: check before signing

- **Wallets:** call `concordify check` before signing any transaction to a contract, and show
  Verified, Disputed or Unverified next to the signature request.
- **Explorers:** replace the single-operator "verified" badge with the Concordify verdict, linking
  to the accountable verifiers behind it.
- **Agent frameworks:** an MCP server exposing `check_contract` and `request_verification`. The core
  logic for both exists in `packages/core` and `packages/requester`.

## 4. Fee model

- **Pay per check, read for free.** A check costs a fee over x402. Reading existing attestations is
  free, and a verifier answers free from its own earlier attestation.
- **The price must cover the attestation.** One `attest` used 2,573 energy, which cost the verifier
  about 21 CCD at testnet rates, while the demo price is 1 CCD. Concordium fees are pegged to the
  euro, so a production price is set in EUR terms: the attestation's cost plus compute.
- **Pay in a stablecoin.** x402 on Concordium already supports PLT stablecoins (EURR, USDR). Pricing
  in them removes CCD price risk for requesters.
- **Keep sponsorship.** The facilitator pays transaction fees, so a requester agent needs to hold
  nothing but the stablecoin.

## 5. Concordium-native verification

Concordium has its own verifiable builds (`cargo concordium verify-build`). A Concordium verifier
engine next to the EVM one would let Concordify attest Concordium smart contract modules too. Our own
registry already passes this check.

## 6. Disputes

Today one dishonest verifier turns a Verified source into Disputed, which is safe but noisy.
Production needs:

- a public dispute record per verifier, computed from the attestations already on chain;
- reputation weighting, so that a verifier repeatedly on the wrong side of a dispute stops counting;
- for verifiers that opt in, a bond that can be slashed when a dispute is decided against them. This
  combines Concordify's accountability with Sorofy's economic security.

## 7. Funding

Apply to the Concordium Grants Program to fund the mainnet deployment, a hosted verifier set run by
independent operators, and the wallet and explorer integrations.

## Known limits, stated plainly

- Concordify gives accountability, not full Sybil resistance (see section 2).
- Proxies are not resolved: the code at the address is what gets checked, not its implementation.
- Solidity only; Vyper and other compilers need their own engines.

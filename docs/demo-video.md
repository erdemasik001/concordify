# Demo video script (about 2:30)

Before recording: start the facilitator, two verifiers and the explorer in four terminal tabs, and
open CCDExplorer on the registry instance. Any `concordify check` step below can be shown in the
explorer instead (http://localhost:4300, the "Try the demo" cards), which reads better on video.

```bash
pnpm facilitator
pnpm verifier --name verifier-a --port 4101
pnpm verifier --name verifier-b --port 4102
pnpm web
```

| Time | Show | Say |
|---|---|---|
| 0:00–0:20 | README first paragraph | "Agents call smart contracts and trust a 'verified source' badge from one explorer's database. If that operator is wrong, the agent signs against code it has never seen. Concordium proves who an agent is; Concordify proves what the contract is, and who vouches for it." |
| 0:20–0:50 | `pnpm request --verifier http://localhost:4101 --no-pay` (the 402), then the requester's agent card in `agent-cards/requester.json` | "Our requester agent wants to touch the ENS registry on Sepolia. It asks a verifier, which answers 402: pay 1 CCD over x402. The fee is sponsored by our facilitator. The verifier only serves requesters with a valid Verified by Concordium badge, and our requester's Ethereum key is bound to its agent through CIS-8." |
| 0:50–1:20 | `pnpm concordify check 11155111 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e`, then one attestation transaction on CCDExplorer | "Two independent verifier agents rebuilt the source with the exact compiler and compared it with the deployed bytecode. Each wrote its verdict to our append-only registry on Concordium, signed by its own account. Each is a registered agent with a valid badge, and its owner holds a Concordium ID credential. Two accounts agree: Verified." |
| 1:20–1:50 | `pnpm concordify check … --source tampered` | "Now the same contract, with a source that changed one token: `msg.sender` became `tx.origin`. Both verifiers say Mismatch, at byte 965. If any verifier had claimed it matched, the verdict would be Disputed, and that verifier's lie would sit on chain forever, under an account tied to a real identity." |
| 1:50–2:10 | `pnpm requester` (ALLOWED), then `pnpm requester --address 0xcA11bde05977b3631167028862bE2a173976CA11` (REFUSED) | "The requester's gate: it proceeds only on Verified. A contract nobody has checked is refused." |
| 2:10–2:30 | The "Verify this without us" section of the README, and `cargo concordium verify-build` | "You don't have to trust us. The registry is a verifiable build, every attestation is an event on chain, every badge can be checked with curl, and every verdict can be recomputed. Next: mainnet registries, KYB-verified verifier operators, wallets that check before signing." |

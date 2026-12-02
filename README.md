# Concordify

Concordium proves who an agent is. Concordify proves what the contract that agent is about to touch
actually is, and who vouches for that.

Before an agent interacts with a contract, it pays independent verifier agents to rebuild the
contract's claimed source and compare it with the code on chain. Each verifier is itself an agent in
Concordium's Agent Registry with a Verified by Concordium badge, so every answer is signed by an
account that leads back to a verified identity. The answers are written to an append-only registry
contract on Concordium, where anyone can read them without trusting us.

Work in progress for the Encode Club × Concordium Trusted Agents Hackathon. Testnet only. See
[`docs/evidence.md`](docs/evidence.md) for what works today and [`docs/friction.md`](docs/friction.md)
for what we ran into.

## Try it

```bash
pnpm install
pnpm test           # offline unit tests
pnpm test:network   # rebuilds real Sepolia contracts and compares them with the chain
pnpm test:contract  # the registry contract, on a simulated chain
pnpm spike          # checks the Concordium testnet facts this project relies on (read-only)
```

To run a paid verification on testnet (needs the wallets described in `.env.example`):

```bash
pnpm facilitator                    # x402 facilitator, sponsored by the `sponsor` wallet
pnpm verifier --name verifier-a     # a verifier agent on port 4101
pnpm request                        # the requester pays 1 CCD and gets an attested verdict
```

Node 22 or newer and pnpm are required. The contract needs Rust with the `wasm32v1-none` target and
`cargo-concordium` 5; `pnpm build:contract` also needs Docker, because it builds verifiably.

## Pre-existing work

`packages/engine` existed before the hackathon. It is the EVM verification engine of
[Arkify](https://github.com/erdemasik001/arkify), copied from commit
[`b70128b`](https://github.com/erdemasik001/arkify/commit/b70128b69e4aab4d237513ab152e9e20460c57f6)
with these changes:

- `src/types.ts` and `test/sourcify.ts` are new. In Arkify the engine took its types and its
  Sourcify helper from Arkify's core package, which is not part of this repository.
- `src/brotli.ts` was removed; it served Arkify's storage format.
- Imports, the package name and the solc cache environment variable were renamed.

Everything else in this repository was written during the hackathon, from 2 December 2026 on.

## License

MIT

# Evidence

Every claim this project makes, tied to a command anyone can run or a transaction anyone can open.
"Partly" means what it says; the missing part is named.

## Phase 0: setup and spike (2026-12-02)

| Claim | Status | Evidence |
|---|---|---|
| We are talking to Concordium testnet | Done | `pnpm spike` reads genesis block `4221332d34e1694168c2a0c0b3fd0f273809612cb13d000d5c2e00e85f50f796` over gRPC from `grpc.testnet.concordium.com:20000`, giving CAIP-2 `ccd:4221332d34e1694168c2a0c0b3fd0f27`. The script aborts on any other genesis. |
| CIS-8004 Agent Registry is `<12802,0>` on testnet | Done | `contract_info` (MCP, `network: "testnet"`); instance on [CCDExplorer](https://ccdexplorer.io/testnet/instance/12802/0). Contract name `CIS-8004`, module `0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb`. |
| CIS-8 External Key Registry is `<12801,0>` on testnet | Done | Same call; instance on [CCDExplorer](https://ccdexplorer.io/testnet/instance/12801/0). Contract name `CIS-8`, module `3236c12fade1b559935906df2e0e43a372234eac5d40599d6e6cb12cdd6b9afd`. |
| The registry's entrypoints and parameter shapes are known, not guessed | Done | `pnpm spike --json` lists them from the instance and its embedded schema; raw answers in [`spike-run.json`](spike-run.json). Owner and status both come from `agentOf`. |
| The return-value layout of `agentOf` is known | Partly | Its decoded shape is known from MCP `agent_of`. Its binary layout, which a cross-contract call needs, is not yet extracted. |
| Badge checks work over MCP and REST | Done | `check_badge` (MCP) and `GET /v1/check-badge/{id}?network=testnet` return the same checks for token 1 on testnet. That agent's badge is invalid (its card URL is a 404), which is a useful negative sample. |
| The engine reproduces real Sepolia contracts | Done | `pnpm test:network`: 17 tests pass, including a full match of the ENS registry at `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` (solc 0.8.17, three files), code hash `0x8ea75f170914f04bc7c03e47eac3d7f5763f40fd5337cad69011bc7245fcf4a0`. |
| The demo's tampered line exists in the real source | Done | `contracts/registry/ENSRegistry.sol` line 21: `require(owner == msg.sender \|\| operators[owner][msg.sender]);` |
| Wallets load and show balance and identity provider | Partly | `pnpm wallets` loads `owner` ([`3tsTqm5…FhL`](https://ccdexplorer.io/testnet/account/3tsTqm5PPMDgQdE6Dt4p86kTqbhKynaHJpUL1un7WXMfe48FhL)): testnet export, 20,000 CCD, credential from identity provider 0. The other six wallets do not exist yet. |
| One agent is registered with a valid badge | Not done | Needs a funded account. |
| One sponsored x402 payment is finalized | Not done | Needs three funded accounts (payer, payee, sponsor). |

## Phase 1: attestation registry contract (2026-12-02)

| Claim | Status | Evidence |
|---|---|---|
| The contract does what it says | Done | `pnpm test:contract`: 11 tests on a simulated chain pass. They cover a successful attestation, the event's byte layout, append-only behaviour, the view filters and pagination, the admin check, every field limit, and rejection of a contract as attester. |
| An account cannot attest twice to the same source for the same code | Done | Test `is_append_only`: a second attestation is rejected with `AlreadyAttested`, whether it repeats the verdict or changes it. |
| The build is verifiable and reproducible | Done | The first `pnpm build:contract` built in `concordium/verifiable-sc-wasm32v1:1`. Two builds gave the same module (SHA-256 `678c134f9cfd1d8d076eb4ec688626b3b286be5f547e53470d8251c483fd3fe5`) and source archive (`18e3711f94c65ef6474cb90436cf4799fddb3f02872db0de0ffa1bec9193b935`). `cargo concordium verify-build --module contracts/artifacts/attestation_registry.wasm.v1 --source contracts/artifacts/attestation_registry.wasm.v1.tar` answers "Source and module match." |
| The module embeds its schema | Done | The build reports a 2358-byte schema embedded in the module. |
| TypeScript writes and reads the contract's exact bytes | Done | `pnpm test`: `packages/core/test/registry.test.ts` compares the encoded `attest` parameter and the decoded events with the byte layout the contract's tests pin. |
| A source link is embedded in the module | Done | The deployed build embeds a link to the source archive at commit [`ea01dcc`](https://raw.githubusercontent.com/erdemasik001/concordify/ea01dccb5b56d8c1790c46579023380a225f998a/contracts/artifacts/attestation_registry.wasm.v1.tar) (same archive hash `18e3711f…b935`). `cargo concordium verify-build --module contracts/artifacts/attestation_registry.wasm.v1`, with no local source, downloads it and answers "Source and module match." Embedding the link changes the module: SHA-256 `4c54758094ce70efc24d7597ec969857e7a9227c2aa78a1264fd90c21b737344`. |
| The registry is deployed on testnet | Done | `pnpm deploy:registry`. Module `4c547580…7344` deployed in [`2e4bf11d…a61d`](https://ccdexplorer.io/testnet/transaction/2e4bf11d4fec52895d0152521be80b1d12edb8405ab54639d4efb380412ea61d); instance [`<13198,0>`](https://ccdexplorer.io/testnet/instance/13198/0) created in [`1023fb50…86db`](https://ccdexplorer.io/testnet/transaction/1023fb5039a7981982255075c188028579c8cd2fd3ef93289f593392710986db), pointing at the CIS-8004 registry `<12802,0>`. Recorded in [`deployments/testnet.json`](../deployments/testnet.json). |
| An attestation is on chain with its event | Done | `pnpm attest:smoke` writes to a made-up target chain, then reads the attestation back through `attestationsFor`. Attestation 2 in [`c6bf50f6…09d4`](https://ccdexplorer.io/testnet/transaction/c6bf50f6f7e18e2556ee79c03c76d8e1ea304b8e3428d3d53f9a5b73c82a09d4); its id was taken from the `Attested` event in the transaction outcome. |
| Append-only holds on chain | Done | The same account attested to the same claim twice: the first became attestation 4 in [`a4092b99…2bc5`](https://ccdexplorer.io/testnet/transaction/a4092b99295465da08bcc3b83a7f10af6d3b9da955723e9071260005b5552bc5); the second, with a changed verdict, was rejected with reject reason `-8` (`AlreadyAttested`) in [`557ad037…36ba`](https://ccdexplorer.io/testnet/transaction/557ad0375f2b9ca7cead46d10b13f99a913ab1bfb3719b6701d0d132f55936ba). |

Attestations 0 and 1 are from the first smoke run, during which the read-back failed on a decoding bug in `packages/core` (fixed in the same commit as this evidence). Attestation 3 is a second clean run.

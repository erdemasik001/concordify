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
| Wallets load and show balance and identity provider | Partly | `pnpm wallets` loads `owner`, `verifier-a`, `requester` and `sponsor`: testnet exports, each funded with 20,000 test CCD, each with a credential from identity provider 0 (one testnet identity, fictional data). `verifier-b`, `verifier-c` and `evil` do not exist yet. |
| One agent is registered with a valid badge | Done | See Phase 2: `verifier-a` and `requester`. |
| One sponsored x402 payment is finalized | Done | See Phase 2: [`5bae9e2d…`](https://ccdexplorer.io/testnet/transaction/5bae9e2dbc10aebd59e9758ea069d1f746c01c33b8f9d78f27ab907348f2b90c). |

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

## Phase 2: verifier service and facilitator (2026-12-02)

| Claim | Status | Evidence |
|---|---|---|
| `verifier-a` is an agent with a valid badge | Done | `pnpm register-agent verifier-a`: token 1623 (`JyP9VXeaNesfD3yhHeWmr`), registered in [`0714a5ba…`](https://ccdexplorer.io/testnet/transaction/0714a5ba8e9ed8e6ec1e0c4048cb12d2120b20419ffcc74d0c8f191f8b09e75e), card pinned in [`3468a949…`](https://ccdexplorer.io/testnet/transaction/3468a94973d06a84b2a3a72fac10c7aa08d75c42abd4ce67cbaa987a5cd13b97). `check_badge` answers `badge_valid: true` with all 15 checks true. |
| `requester` is an agent with a valid badge | Done | `pnpm register-agent requester`: token 1624 (`JyP9VYk4JgNb3BDRjVCrf`), registered in [`282267ca…`](https://ccdexplorer.io/testnet/transaction/282267ca5686f085da69445d382c6a6ec4f8b715d8e40e6a4882e3c9f6df6b96), card pinned in [`946aa4d8…`](https://ccdexplorer.io/testnet/transaction/946aa4d8c5fcd0a24e9f5b123e63fa8843daf6d2e1db0d4e069ff7cc90732dcd). `GET /v1/check-badge/<account>?network=testnet` answers `summary.valid: 1`. |
| Registration can be rerun safely | Done | A second `pnpm register-agent verifier-a` registers nothing and sends no transaction: it finds the token and the pinned card, and rechecks the badge. |
| A request without payment gets 402 | Done | `pnpm request --no-pay`: HTTP 402 asking for `1000000` microCCD (1 CCD) to `verifier-a`, with the facilitator's `sponsor` account as `feePayer`. |
| A payer without a badge gets 403 and is not charged | Done | `pnpm request --wallet owner` (`owner` has no agent): the facilitator verified the payment, the verifier answered 403 `requester_not_verified`, and the facilitator log shows no settlement. `owner`'s balance was unchanged. |
| A paying requester with a badge gets an attestation | Done | `pnpm request`: HTTP 200 after 12.9 s for the ENS registry on Sepolia with its Sourcify source, verdict `FullMatch`. Attestation 5 in [`18be15a6…`](https://ccdexplorer.io/testnet/transaction/18be15a6821b8f871748077d0eeb110dd4c4e1786bced0ef8ecead4f127571ab), signed by `verifier-a` under agent token 1623; the payment was settled afterwards in [`5bae9e2d…`](https://ccdexplorer.io/testnet/transaction/5bae9e2dbc10aebd59e9758ea069d1f746c01c33b8f9d78f27ab907348f2b90c). |
| The payment is sponsored | Done | `requester`'s balance fell by exactly 1 CCD; the fee was paid by `sponsor`. |
| A repeated request is free | Done | The same request again: HTTP 200 in 0.2 s, `cached: true`, attestation 5, no payment asked and none taken. |
| Refused and failed requests are never charged | Done | `pnpm test`: `packages/verifier/test/app.test.ts` covers no badge (403), badge service down (503), engine error (503, nothing attested), attestation rejected (409), chain unreadable (503 before any payment), malformed request (400 before any payment), and the rate limit (429). In each case the fake facilitator records no settlement. The Express middleware cancels settlement for any answer of 400 or above. |
| Badge checks fail closed | Done | `packages/core/test/agents.test.ts`: an HTTP error, a network error, or an answer about another network or account is an error, never a valid badge. |

The rate limit (30 requests per requester per hour) is tested offline only.

### Cost of one paid verification

| Transaction | Paid by | Energy | Cost (testnet CCD) |
|---|---|---|---|
| `attest` | `verifier-a` | 2,573 | 21.44 |
| x402 payment of 1 CCD | `sponsor` | | about 5.3 |

At testnet rates the attestation costs the verifier about 21 times the 1 CCD price. The price is a setting (`VERIFY_PRICE_MICROCCD`); the fee model is discussed in the path to production.

## Phase 3: verdict, CLI and the remaining agents (2026-12-03 to 2026-12-09)

| Claim | Status | Evidence |
|---|---|---|
| The verdict counts only accountable attesters | Done | `pnpm test`: `packages/core/test/verdict.test.ts`, one test per rule. An attestation does not count if the attester does not own the agent it names (a), the agent is revoked (b), its badge is invalid (c), the owner has no unexpired credential from a trusted identity provider (d), or the agent registry is not trusted (e). An excluded mismatch cannot dispute anything. |
| Counting is per distinct account | Done | Same file: one account holding two agents counts once. |
| Verdict rules | Done | Same file: Verified (≥2 accounts match, none mismatch), Disputed (match and mismatch for the same source), WeaklyVerified (one match), Mismatch (only mismatches), Unverified (nothing counts). One Verified source settles the contract; without one, any Disputed source makes the contract Disputed. |
| A failed lookup never yields a verdict | Done | `packages/core/test/check.test.ts`: if the code, the attestations, an agent, a badge or a credential cannot be read, the answer is Unverified with `answered: false`. The test case shows that skipping the one failing attester would instead have produced Verified. |
| The CLI reads live data and exits with the documented codes | Done | `pnpm concordify check 11155111 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` → WeaklyVerified (only `verifier-a` has attested yet), exit 1. Multicall3 at `0xcA11bde05977b3631167028862bE2a173976CA11` → Unverified, exit 1. With the Concordium node unreachable → "no answer could be given", exit 3. Exit-code mapping tested in `packages/cli/test/report.test.ts`. |
| The requester's Ethereum key is bound to its agent | Done | `pnpm bind-ethereum requester`: Sepolia address `0x8eE356EE5935Ad4D65d3cEB94782f16Aa1B35aF1` bound to the requester's account through CIS-8 in [`dc13880a…`](https://ccdexplorer.io/testnet/transaction/dc13880aaf62fde623639934a1899ca43ef021f1def30f997bc66041c7ae3438), and named as agent 1624's `Cis8` external reference in [`3ed3bad6…`](https://ccdexplorer.io/testnet/transaction/3ed3bad6fa04c3ed48ecb163998354cd3865913cfa90a7077469f1261c824d10). `agent_by_external_reference` finds agent 1624 from the Ethereum key; the badge stays valid. A second run sends nothing. |
| `verifier-b` is an agent with a valid badge | Done | `pnpm register-agent verifier-b`: token 2155 (`JyP9VuYhmYcQC8KMrXLst`). The first badge check failed because the badge service's own node answered HTTP 429; a rerun of the same script found everything in place and the badge valid. |
| Five badged agents | Partly | Three agents (`verifier-a`, `verifier-b`, `requester`) have valid badges. Following the plan's cut list for the time left, `verifier-c` and `evil` were not created: Verified needs two accounts, and Disputed is shown by unit tests (`verdict.test.ts`, `check.test.ts`). |
| ENS registry, true source: Verified | Done | `verifier-b` was paid in [`2f2c5982…`](https://ccdexplorer.io/testnet/transaction/2f2c59822deeda3d85535f429da388de82c1b12e20eb3599f91cf6bd7a2ee59f) and attested FullMatch in [`0183b66b…`](https://ccdexplorer.io/testnet/transaction/0183b66bc9b835d0cd0a8f983e3bdb7d19d7bed459ec44ff8963d6a2cf7d5b70) (attestation 6). With `verifier-a`'s attestation 5, `pnpm concordify check 11155111 0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e` answers VERIFIED, matched by 2 accounts, exit 0. |
| ENS registry, tampered source: Mismatch | Done | The source with `owner == msg.sender` changed to `owner == tx.origin`. `verifier-a` attested Mismatch in [`9841c52c…`](https://ccdexplorer.io/testnet/transaction/9841c52c0ff0e1e605d4a1b35aeecb466d55d498c6a44e855e3ad4ee70547744) (paid [`dc9615d9…`](https://ccdexplorer.io/testnet/transaction/dc9615d9f31b25e8351fde820b268ef1363a6de26668afa0b568e2872c6a4040)), and `verifier-b` in [`960af44a…`](https://ccdexplorer.io/testnet/transaction/960af44aaa3c52b0c6a27c4c6a3096bb9a857b636ef915ef13020e4e7bfab21a) (paid [`ce7f0650…`](https://ccdexplorer.io/testnet/transaction/ce7f0650e990d9ad5d5bfc142f34b873fa23248bac359d453ddbd4ed6e87d688)). Both report "Runtime bytecode differs at byte 965". `--source tampered` answers MISMATCH, exit 1. |
| A contract nobody checked: Unverified | Done | Multicall3 `0xcA11bde05977b3631167028862bE2a173976CA11`: UNVERIFIED, exit 1. |

## Phase 4: requester gate and end-to-end (2026-12-09)

| Claim | Status | Evidence |
|---|---|---|
| The requester touches a contract only when Verified | Done | `pnpm requester` (ENS, true source): "GATE: ALLOWED", then reads the ENS root owner on Sepolia, exit 0. `pnpm requester --source tampered`: "GATE: REFUSED. Mismatch", exit 1. `pnpm requester --address 0xcA11bde05977b3631167028862bE2a173976CA11`: "GATE: REFUSED. Unverified", exit 1. |
| One command checks every scenario | Partly | `pnpm e2e`: all three scenarios pass against the chain. It is read-only: attestations are final, so the paid steps that created them cannot be replayed from scratch on the same registry. They are recorded above with their transactions. |

## Demo video (2026-12-09)

| Claim | Status | Evidence |
|---|---|---|
| The video shows a live paid verification | Done | Recorded for the video: `pnpm request --verifier http://localhost:4101 --address 0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14` (WETH9 on Sepolia). The answer was HTTP 200 FullMatch; attestation 9 in [`19dc90dd…`](https://ccdexplorer.io/testnet/transaction/19dc90ddb57a229845657ddaa65470fb346812b16af56966d67fccfa794ebcc1), paid in [`cdea6191…`](https://ccdexplorer.io/testnet/transaction/cdea619193e5bd4e12f59f2a02a28b9c07adeb0f1d6d308cfc5c83a59a5a2f28). WETH9 is therefore WeaklyVerified (one verifier). |
| The video shows the 402 | Done | `pnpm request --no-pay --verifier http://localhost:4101 --address 0xcA11bde05977b3631167028862bE2a173976CA11`: HTTP 402, 1 CCD to `verifier-a`, `feePayer` = `sponsor`. Nothing was paid, so Multicall3 stays Unverified. |

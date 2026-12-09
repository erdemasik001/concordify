# Friction log

Where Concordium's documentation, tooling or live testnet differed from what we expected while
building Concordify. Each entry: date, what we expected, what happened, what we did.

## 2026-12-02

### The registry MCP defaults to mainnet, and the indexer to devnet

- **Expected:** every tool of `https://agent-registry-mcp.concordium.com/mcp` defaults to `devnet`.
- **Happened:** `tools/list` shows `network` defaulting to `"mainnet"` on all 41 tools. The indexer
  (`agent-registry-indexer.concordium.com/agents`) defaults to `devnet` when `?network=` is omitted.
  Two services of the same product, two different defaults, neither of them testnet.
- **Did:** every call passes `network: "testnet"` explicitly; `scripts/spike.ts` wraps tool calls so
  the network cannot be left out, and refuses to run if the node's genesis block is not testnet's.

### The MCP reports an indexer URL that only it can reach

- **Expected:** `network_status` / `agent_registry_capabilities` name the public indexer.
- **Happened:** both answer `indexer_url: "http://127.0.0.1:4400"`, the server's own loopback.
- **Did:** use `https://agent-registry-indexer.concordium.com` directly. It has no `/health`
  endpoint (HTTP 404); `/agents?limit=1&network=testnet` serves as the liveness check.

### Two explorers

- **Expected:** `https://ccdexplorer.io/testnet/...` is the explorer.
- **Happened:** `contract_info` reports `explorer_base: "https://testnet.ccdscan.io"`. Both sites
  answer. The hackathon asks for CCDExplorer links.
- **Did:** evidence links use ccdexplorer.io.

### `Cis10` is not in the deployed schema at all

- **Expected:** the `Cis10` external reference exists but is broken on the live deployment.
- **Happened:** the embedded schema of CIS-8004 `<12802,0>` has a single variant for
  `external_reference.kind`: `Cis8`. `setExternalRegistries` takes only `cis8_contract`, while the
  MCP's `build_set_external_registries` still asks for a `cis10_contract`.
- **Did:** `Cis8` only, as planned.

### Token ids are CIS-2 token ids, not `u64`

- **Expected:** CIS-8004 entrypoints take `agent_token_id: u64`.
- **Happened:** every entrypoint's schema takes `token_id` as a hex string, that is a CIS-2
  `TokenId` (length-prefixed bytes). The MCP accepts a number and encodes it. Token ids start at 0.
- **Did:** our contract will store the id as `u64` and encode it as an 8-byte CIS-2 token id when it
  calls the registry. The byte order is to be confirmed against `parse_token_address` in Phase 1.

### One view answers both "who owns it" and "is it active"

- **Expected:** separate owner and status views, names unknown.
- **Happened:** there is no `ownerOf`. `agentOf(token_id)` returns the whole record, including
  `owner_account` and `status`. `balanceOf` gives ownership alone.
- **Did:** the on-chain ownership check (stretch 1) will call `agentOf`. Its parameter schema is
  verified; the binary layout of its return value is not yet, since the SDK helper we used only
  exposes parameter schemas.

### pnpm 12 stops the install on `protobufjs`'s build script

- **Happened:** installing `@concordium/web-sdk` fails with `ERR_PNPM_IGNORED_BUILDS` because its
  dependency `protobufjs` has a postinstall script that pnpm 12 will not run unasked.
- **Did:** `allowBuilds: { protobufjs: false }` in `pnpm-workspace.yaml`. The script is not needed.

### `concordium-std` 11 dropped the `std` feature and the old Wasm target

- **Expected:** the usual contract template: a `std` feature in `Cargo.toml`, target
  `wasm32-unknown-unknown`, and a verifiable build image named `concordium/verifiable-sc:<version>`.
- **Happened:** `concordium-std` 11.0.0 has no `std` feature (Cargo refuses to resolve a manifest that
  asks for it), contracts are `no_std` and build for `wasm32v1-none`, and `cargo-concordium` 5.0.0
  defaults to the image `concordium/verifiable-sc-wasm32v1:1`. Embedding the schema is now the
  default, so `-e` only prints a notice. Guides and older example contracts still show the old setup.
- **Did:** a plain `concordium-std = "11.0"` dependency, `#![cfg_attr(not(test), no_std)]`, and the
  default image.

### The verifiable build archives everything that is not gitignored

- **Happened:** `cargo concordium test` writes `concordium-out/module.wasm.v1` into the crate. The
  next verifiable build packed that file into the source archive, which changed the archive's hash.
- **Did:** the crate has its own `.gitignore` for `concordium-out/`, and build outputs go to
  `contracts/artifacts/`, outside the crate. After that, two builds gave identical hashes.

### The transaction builder's types do not survive being passed to a helper

- **Happened:** in `@concordium/web-sdk` 12.1.0, `Transaction.updateContract(...)` returns a builder
  whose `addMetadata` is generic over `this`. A function that accepts "any unsent transaction" and
  calls `addMetadata(...).build()` on it does not typecheck, whichever of the exported types it uses.
- **Did:** our `submit` helper takes a callback that receives the metadata and returns the built
  transaction, so the builder chain stays at the call site where its type is known.

### Testnet identity providers take fictional data, but say so only on the form

- **Expected:** from older guides, a "Concordium testnet IP" that issues identities without checks.
- **Happened:** the Wallet for Web lists the same provider names on testnet as on mainnet, and the
  testnet ones ask for passport details. Only a line on the form itself says to use fictional
  information. Since both networks look alike, it is easy to complete a real identity check on
  mainnet by mistake while meaning to set up testnet, which is what happened to us first.
- **Did:** identity created on testnet with fictional data.

### The schema decoder returns bytes as bigints

- **Happened:** `deserializeReceiveReturnValue` returns a `[u8; 32]` as an array of `bigint`, so
  `Buffer.from(array)` throws "Cannot convert a BigInt value to a number". Our first on-chain
  read-back failed this way, after the write had succeeded.
- **Did:** convert each element with `Number` before building the buffer.

### The registry's `build_*` tools return more than the docs say

- **Expected:** `{hex, schema_json}`.
- **Happened:** `build_register` and `build_set_agent_uri` return `contract_address`,
  `receive_name`, `parameter_hex`, `parameter_json` and `suggested_energy`. That is everything
  needed to send the update, which made the integration easier than expected.
- **Did:** `sendBuiltUpdate` in `packages/core` sends exactly what the tool returns, after checking
  that it names testnet.

### An Agent Card contains its own URL

- **Expected:** host each card at a URL pinned to the commit that adds it.
- **Happened:** `build_agent_card` writes `agent_uri` into the card's `url` field, so the card's bytes
  depend on its URL. A URL that names the commit containing the card cannot exist.
- **Did:** cards are served from the `agent-cards` branch at a fixed path. The SHA-256 pinned on chain
  by `setAgentURI` keeps the bytes fixed: any change to a card makes its badge invalid until it is
  pinned again.

### The badge service writes the testnet CAIP-2 id in two ways

- **Happened:** in `check-badge` answers, `expected.tokenAddress_format` uses
  `ccd:4221332d34e1694168c2a0c0b3fd0f27` (32 hex characters, as CAIP-2 specifies), while
  `expected.owner_account_format` and `expected.contracts` use the full 64-character genesis hash.
  Cards built by `build_agent_card` use the 32-character form throughout, and they validate.
- **Did:** nothing; we use the card builder's output as it is.

### x402 does not know CCD as a default asset

- **Happened:** `@x402/concordium`'s default asset table lists only USDR. A client built with
  `x402Client.fromConfig` refuses to pay in CCD ("All payment requirements were rejected by
  spendControls") unless CCD is allowed explicitly.
- **Did:** the requester allows CCD with a cap of 2 CCD per payment, and pays only the account the
  verifier names on its status page.

### The x402 Concordium payload has no top-level `sender`

- **Expected:** the package README shows the payload as `{ signedTransaction, sender }`.
- **Happened:** the 2.33.0 client sends only `{ signedTransaction }`.
- **Did:** the verifier reads the payer from `signedTransaction.header.sender`, the account whose
  signature the facilitator verifies against the chain.

### There is no hosted testnet facilitator in the package

- **Happened:** `@x402/concordium` provides the facilitator's verification and settlement logic but no
  HTTP server, and `@x402/facilitator` does not exist on npm.
- **Did:** `packages/facilitator` serves `/supported`, `/verify` and `/settle` around it, sponsored
  by the `sponsor` wallet.

### The testnet identity provider without document checks does exist

- **Correction** to an earlier entry: the testnet chain lists six identity providers, and provider 0
  is "Concordium testnet IP". Our accounts' credentials come from it. The wallet shows providers by
  display name, which is why we did not recognise it as the one older guides describe.

### CIS-8 binding worked as documented

- **Happened:** `build_cis8_canonical_bytes` → `personal_sign` with the Ethereum key →
  `build_cis8_register` → `build_set_external_reference` with `kind: "Cis8"` worked on the first
  try, and the badge stayed valid without changing the card. Recorded here because it is the one
  multi-step registry flow that needed no workaround.

### The badge service can be rate limited by its own node

- **Happened (2026-12-09):** a `check_badge` call failed with "chain RPC failed … 429 Too Many
  Requests", which came from the service's own connection to the chain. Twenty seconds later the same
  check passed.
- **Did:** nothing in the code. Readers already fail closed, so such an error makes the answer
  Unverified rather than wrong. A production reader would retry with backoff.

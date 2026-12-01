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

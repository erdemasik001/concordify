# Encode submission

## One line

Concordium proves who an agent is. Concordify proves what the contract that agent is about to touch
actually is, and who vouches for that.

## Description

AI agents increasingly call smart contracts on their own. To decide whether a contract is safe, they
trust a "verified source" badge on a block explorer, which comes from a single operator's database.
Concordify replaces that operator with a network of verifier agents who are themselves accountable.

Before touching a contract, a requester agent pays verifier agents over x402. Each verifier rebuilds
the claimed source with the exact compiler, compares it with the code deployed on chain, and records
its verdict in an append-only registry contract on Concordium, under its own account. The verdict
counts only verifiers that are registered agents with a valid Verified by Concordium badge, whose
owner holds a Concordium ID credential, and it counts distinct accounts. Two or more matches and no
mismatch give Verified; disagreement gives Disputed. A verifier that lies leaves a permanent,
attributable record. Every lookup fails closed. The requester's gate proceeds only on Verified.

## Concordium components used

- **Agent Registry (CIS-8004):** verifiers and the requester are registered agents. Ownership and
  status are checked for every attestation.
- **Verified by Concordium badge:** required for an attestation to count, and for a requester to be
  served.
- **Concordium ID credentials:** the attester's owner must hold an unexpired credential from a
  trusted identity provider.
- **CIS-8:** the requester's Ethereum (Sepolia) key is bound to its Concordium account and set as
  its agent's external reference.
- **x402 with sponsored transactions:** verifiers charge 1 CCD per check, and a self-hosted
  facilitator pays the fees.
- **Our own smart contract:** an append-only attestation registry. It is a verifiable build with an
  embedded source link.
- **Agent Registry MCP server and REST API:** used to build every registry transaction and to check
  badges.

## Links

- Repository: https://github.com/erdemasik001/concordify
- Demo video: https://youtu.be/VMP4bOjIdqg
- Path to production: https://github.com/erdemasik001/concordify/blob/main/docs/path-to-production.md
- Evidence, every claim tied to a command or a transaction:
  https://github.com/erdemasik001/concordify/blob/main/docs/evidence.md

## CCDExplorer (testnet)

- Attestation registry instance: https://ccdexplorer.io/testnet/instance/13198/0
- An attestation (`verifier-b`, ENS registry, FullMatch):
  https://ccdexplorer.io/testnet/transaction/0183b66bc9b835d0cd0a8f983e3bdb7d19d7bed459ec44ff8963d6a2cf7d5b70
- An x402 payment (sponsored):
  https://ccdexplorer.io/testnet/transaction/5bae9e2dbc10aebd59e9758ea069d1f746c01c33b8f9d78f27ab907348f2b90c
- Verifier agents: token 1623 (`verifier-a`), registered in
  https://ccdexplorer.io/testnet/transaction/0714a5ba8e9ed8e6ec1e0c4048cb12d2120b20419ffcc74d0c8f191f8b09e75e;
  token 2155 (`verifier-b`)
- CIS-8 binding of the requester's Ethereum key:
  https://ccdexplorer.io/testnet/transaction/dc13880aaf62fde623639934a1899ca43ef021f1def30f997bc66041c7ae3438

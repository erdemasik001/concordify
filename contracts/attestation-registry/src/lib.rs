//! Concordify attestation registry.
//!
//! An append-only log of source-verification attestations. A verifier agent rebuilds the source
//! claimed for a contract on some chain, compares the result with the code deployed there, and
//! records its verdict here under its own Concordium account. Nothing is ever edited or removed:
//! a verifier that lied stays on record, under an account that leads back to an identity.
//!
//! The registry does not decide whether a contract is verified. It records who said what. Readers
//! decide which attesters count, by checking each one's agent record and badge in the CIS-8004
//! Agent Registry named in the attestation.
#![cfg_attr(not(test), no_std)]

use concordium_std::*;

/// Longest accepted `target_chain`, a CAIP-2 chain id such as `eip155:11155111`.
pub const MAX_CHAIN_LEN: usize = 64;
/// Longest accepted `address`, in the target chain's own notation.
pub const MAX_ADDRESS_LEN: usize = 128;
/// Longest accepted `evidence_uri`.
pub const MAX_EVIDENCE_URI_LEN: usize = 256;
/// Longest accepted `compiler`.
pub const MAX_COMPILER_LEN: usize = 64;
/// Most attestations one view call returns.
pub const MAX_PAGE_SIZE: u32 = 50;

/// A 32-byte hash.
pub type Hash = [u8; 32];

/// What a verifier concluded about one source and one deployed code.
#[derive(Serialize, SchemaType, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Verdict {
    /// The source compiles to exactly the deployed code, metadata hash included.
    FullMatch,
    /// The executable code is identical, but the exact source files are not proven.
    PartialMatch,
    /// The source does not compile to the deployed code.
    Mismatch,
    /// The verifier could not reach a conclusion.
    Error,
}

/// The parameter of `attest`.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct AttestParams {
    /// CAIP-2 id of the chain the contract is on.
    pub target_chain: String,
    /// The contract's address, in the canonical notation of that chain. For EVM chains: lowercase
    /// hex with the `0x` prefix. The registry compares addresses byte for byte.
    pub address: String,
    /// Hash of the deployed code the verdict is about.
    pub code_hash: Hash,
    /// Hash of the source bundle the verdict is about.
    pub source_hash: Hash,
    pub verdict: Verdict,
    /// The CIS-8004 Agent Registry in which the attester is an agent.
    pub agent_registry: ContractAddress,
    /// The attester's agent token id in that registry.
    pub agent_token_id: u64,
    /// Where the verifier published the details of this verification. May be empty.
    pub evidence_uri: String,
    /// The compiler the verifier used, e.g. `solc 0.8.17+commit.8df45f5f`. May be empty.
    pub compiler: String,
}

/// One recorded attestation.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct Attestation {
    /// Position in the log, starting at 0.
    pub id: u64,
    pub target_chain: String,
    pub address: String,
    pub code_hash: Hash,
    pub source_hash: Hash,
    pub verdict: Verdict,
    pub agent_registry: ContractAddress,
    pub agent_token_id: u64,
    pub evidence_uri: String,
    pub compiler: String,
    /// The account that signed the attestation.
    pub attester: AccountAddress,
    /// Block time at which it was recorded. Set by the contract, not the attester.
    pub timestamp: Timestamp,
}

/// The parameter of `attestationsFor`.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct TargetQuery {
    pub target_chain: String,
    pub address: String,
    pub code_hash: Hash,
    /// How many attestations to skip, oldest first.
    pub offset: u64,
    /// How many to return at most. Capped at `MAX_PAGE_SIZE`.
    pub limit: u32,
}

/// The parameter of `attestationsByAgent`.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct AgentQuery {
    pub agent_registry: ContractAddress,
    pub agent_token_id: u64,
    pub offset: u64,
    pub limit: u32,
}

/// A slice of the attestations a query matches, oldest first.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct AttestationPage {
    /// How many attestations match in all.
    pub total: u64,
    pub attestations: Vec<Attestation>,
}

/// The answer of `config`.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
pub struct Config {
    pub admin: AccountAddress,
    /// The Agent Registry this deployment points readers to.
    pub agent_registry: ContractAddress,
    /// How many attestations have been recorded.
    pub attestation_count: u64,
}

/// The events this contract logs. Together they are the registry's audit trail.
#[derive(Serialize, SchemaType, Clone, PartialEq, Eq, Debug)]
#[concordium(repr(u8))]
pub enum Event {
    #[concordium(tag = 0)]
    Attested {
        id: u64,
        target_chain: String,
        address: String,
        code_hash: Hash,
        source_hash: Hash,
        verdict: Verdict,
        agent_registry: ContractAddress,
        agent_token_id: u64,
        attester: AccountAddress,
    },
    #[concordium(tag = 1)]
    AgentRegistryUpdated { agent_registry: ContractAddress },
}

#[derive(Serialize, SchemaType, Reject, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Error {
    /// The parameter could not be parsed.
    #[from(ParseError)]
    ParseParams,
    /// The event log is full.
    LogFull,
    /// The event could not be serialized.
    LogMalformed,
    /// Only an account can attest; a contract cannot.
    OnlyAccount,
    /// Only the admin can do this.
    Unauthorized,
    /// `target_chain` or `address` is empty.
    EmptyField,
    /// A text field is longer than its limit.
    FieldTooLong,
    /// This account already attested to this source for this code. Attestations are final.
    AlreadyAttested,
}

impl From<LogError> for Error {
    fn from(error: LogError) -> Self {
        match error {
            LogError::Full => Error::LogFull,
            LogError::Malformed => Error::LogMalformed,
        }
    }
}

#[derive(Serial, DeserialWithState)]
#[concordium(state_parameter = "S")]
struct State<S = StateApi> {
    admin: AccountAddress,
    agent_registry: ContractAddress,
    /// The log: attestation id to attestation. Ids are dense, so its size is the next id.
    attestations: StateMap<u64, Attestation, S>,
    /// For each (chain, address, code hash): how many attestations there are.
    target_count: StateMap<Hash, u64, S>,
    /// For each (chain, address, code hash) and position: the attestation's id.
    target_index: StateMap<(Hash, u64), u64, S>,
    /// For each (agent registry, token id): how many attestations there are.
    agent_count: StateMap<(ContractAddress, u64), u64, S>,
    /// For each (agent registry, token id) and position: the attestation's id.
    agent_index: StateMap<(ContractAddress, u64, u64), u64, S>,
    /// (attester, chain, address, code hash, source hash) combinations already attested to.
    seen: StateSet<Hash, S>,
    next_id: u64,
}

/// Hashes a (chain, address, code hash) triple into a fixed-size key. The lengths are part of the
/// hashed bytes, so two different triples cannot produce the same input.
fn target_key(
    crypto: &impl HasCryptoPrimitives,
    target_chain: &str,
    address: &str,
    code_hash: &Hash,
) -> Hash {
    crypto.hash_sha2_256(&to_bytes(&(target_chain, address, code_hash))).0
}

fn check_text(text: &str, max: usize) -> Result<(), Error> {
    ensure!(text.len() <= max, Error::FieldTooLong);
    Ok(())
}

/// Creates the registry. The account that creates it becomes its admin.
#[init(contract = "attestation_registry", parameter = "ContractAddress", event = "Event")]
fn init(ctx: &InitContext, state_builder: &mut StateBuilder) -> InitResult<State> {
    let agent_registry: ContractAddress = ctx.parameter_cursor().get()?;
    Ok(State {
        admin: ctx.init_origin(),
        agent_registry,
        attestations: state_builder.new_map(),
        target_count: state_builder.new_map(),
        target_index: state_builder.new_map(),
        agent_count: state_builder.new_map(),
        agent_index: state_builder.new_map(),
        seen: state_builder.new_set(),
        next_id: 0,
    })
}

/// Records an attestation under the sender's account and returns its id.
///
/// An account can attest once to a given source for a given deployed code. There is no way to
/// change or withdraw an attestation.
#[receive(
    contract = "attestation_registry",
    name = "attest",
    parameter = "AttestParams",
    return_value = "u64",
    error = "Error",
    mutable,
    enable_logger,
    crypto_primitives
)]
fn attest(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
    crypto: &impl HasCryptoPrimitives,
) -> Result<u64, Error> {
    let attester = match ctx.sender() {
        Address::Account(account) => account,
        Address::Contract(_) => bail!(Error::OnlyAccount),
    };
    let params: AttestParams = ctx.parameter_cursor().get()?;
    ensure!(!params.target_chain.is_empty() && !params.address.is_empty(), Error::EmptyField);
    check_text(&params.target_chain, MAX_CHAIN_LEN)?;
    check_text(&params.address, MAX_ADDRESS_LEN)?;
    check_text(&params.evidence_uri, MAX_EVIDENCE_URI_LEN)?;
    check_text(&params.compiler, MAX_COMPILER_LEN)?;

    let target = target_key(crypto, &params.target_chain, &params.address, &params.code_hash);
    let claim = crypto.hash_sha2_256(&to_bytes(&(attester, target, params.source_hash))).0;

    let state = host.state_mut();
    ensure!(state.seen.insert(claim), Error::AlreadyAttested);

    let id = state.next_id;
    state.next_id += 1;

    let position = state.target_count.get(&target).map(|count| *count).unwrap_or(0);
    let _ = state.target_count.insert(target, position + 1);
    let _ = state.target_index.insert((target, position), id);

    let agent = (params.agent_registry, params.agent_token_id);
    let position = state.agent_count.get(&agent).map(|count| *count).unwrap_or(0);
    let _ = state.agent_count.insert(agent, position + 1);
    let _ = state.agent_index.insert((agent.0, agent.1, position), id);

    logger.log(&Event::Attested {
        id,
        target_chain: params.target_chain.clone(),
        address: params.address.clone(),
        code_hash: params.code_hash,
        source_hash: params.source_hash,
        verdict: params.verdict,
        agent_registry: params.agent_registry,
        agent_token_id: params.agent_token_id,
        attester,
    })?;

    let _ = state.attestations.insert(id, Attestation {
        id,
        target_chain: params.target_chain,
        address: params.address,
        code_hash: params.code_hash,
        source_hash: params.source_hash,
        verdict: params.verdict,
        agent_registry: params.agent_registry,
        agent_token_id: params.agent_token_id,
        evidence_uri: params.evidence_uri,
        compiler: params.compiler,
        attester,
        timestamp: ctx.metadata().slot_time(),
    });
    Ok(id)
}

/// Collects the attestations at positions `offset..offset + limit` of an index.
fn page(
    state: &State,
    total: u64,
    offset: u64,
    limit: u32,
    id_at: impl Fn(u64) -> Option<u64>,
) -> AttestationPage {
    let end = total.min(offset.saturating_add(u64::from(limit.min(MAX_PAGE_SIZE))));
    let mut attestations = Vec::new();
    for position in offset..end {
        if let Some(attestation) = id_at(position).and_then(|id| state.attestations.get(&id)) {
            attestations.push(attestation.clone());
        }
    }
    AttestationPage { total, attestations }
}

/// Every attestation made about one deployed code at one address, oldest first.
#[receive(
    contract = "attestation_registry",
    name = "attestationsFor",
    parameter = "TargetQuery",
    return_value = "AttestationPage",
    error = "Error",
    crypto_primitives
)]
fn attestations_for(
    ctx: &ReceiveContext,
    host: &Host<State>,
    crypto: &impl HasCryptoPrimitives,
) -> Result<AttestationPage, Error> {
    let query: TargetQuery = ctx.parameter_cursor().get()?;
    check_text(&query.target_chain, MAX_CHAIN_LEN)?;
    check_text(&query.address, MAX_ADDRESS_LEN)?;
    let target = target_key(crypto, &query.target_chain, &query.address, &query.code_hash);
    let state = host.state();
    let total = state.target_count.get(&target).map(|count| *count).unwrap_or(0);
    Ok(page(state, total, query.offset, query.limit, |position| {
        state.target_index.get(&(target, position)).map(|id| *id)
    }))
}

/// Every attestation made in the name of one agent, oldest first.
#[receive(
    contract = "attestation_registry",
    name = "attestationsByAgent",
    parameter = "AgentQuery",
    return_value = "AttestationPage",
    error = "Error"
)]
fn attestations_by_agent(ctx: &ReceiveContext, host: &Host<State>) -> Result<AttestationPage, Error> {
    let query: AgentQuery = ctx.parameter_cursor().get()?;
    let state = host.state();
    let agent = (query.agent_registry, query.agent_token_id);
    let total = state.agent_count.get(&agent).map(|count| *count).unwrap_or(0);
    Ok(page(state, total, query.offset, query.limit, |position| {
        state.agent_index.get(&(agent.0, agent.1, position)).map(|id| *id)
    }))
}

/// One attestation by its id, or `None` if the log is not that long yet.
#[receive(
    contract = "attestation_registry",
    name = "getAttestation",
    parameter = "u64",
    return_value = "Option<Attestation>",
    error = "Error"
)]
fn get_attestation(ctx: &ReceiveContext, host: &Host<State>) -> Result<Option<Attestation>, Error> {
    let id: u64 = ctx.parameter_cursor().get()?;
    Ok(host.state().attestations.get(&id).map(|attestation| attestation.clone()))
}

/// The registry's admin, the Agent Registry it points to, and the length of the log.
#[receive(contract = "attestation_registry", name = "config", return_value = "Config")]
fn config(_ctx: &ReceiveContext, host: &Host<State>) -> ReceiveResult<Config> {
    let state = host.state();
    Ok(Config {
        admin: state.admin,
        agent_registry: state.agent_registry,
        attestation_count: state.next_id,
    })
}

/// Points the registry at another Agent Registry. Admin only. Recorded attestations keep the
/// registry they named.
#[receive(
    contract = "attestation_registry",
    name = "setAgentRegistry",
    parameter = "ContractAddress",
    error = "Error",
    mutable,
    enable_logger
)]
fn set_agent_registry(
    ctx: &ReceiveContext,
    host: &mut Host<State>,
    logger: &mut Logger,
) -> Result<(), Error> {
    ensure!(ctx.sender() == Address::Account(host.state().admin), Error::Unauthorized);
    let agent_registry: ContractAddress = ctx.parameter_cursor().get()?;
    host.state_mut().agent_registry = agent_registry;
    logger.log(&Event::AgentRegistryUpdated { agent_registry })?;
    Ok(())
}

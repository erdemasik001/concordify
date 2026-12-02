//! Integration tests: the compiled module, run on a simulated chain.
//! Run with `cargo concordium test`, which builds the module first.
use attestation_registry::*;
use concordium_smart_contract_testing::*;
use concordium_std::{Deserial, Serial};

const ADMIN: AccountAddress = AccountAddress([1; 32]);
const ALICE: AccountAddress = AccountAddress([2; 32]);
const BOB: AccountAddress = AccountAddress([3; 32]);
const AGENT_REGISTRY: ContractAddress = ContractAddress { index: 12802, subindex: 0 };
const START: u64 = 1_796_000_000_000;

const SEPOLIA: &str = "eip155:11155111";
const ENS: &str = "0x00000000000c2e074ec69a0dfb2997ba6c7d2e1e";
const CODE: Hash = [0xc0; 32];
const SOURCE: Hash = [0x50; 32];

fn setup() -> (Chain, ContractAddress) {
    let mut chain = Chain::new_with_time(Timestamp::from_timestamp_millis(START));
    for account in [ADMIN, ALICE, BOB] {
        chain.create_account(Account::new(account, Amount::from_ccd(10_000)));
    }
    let module = module_load_output().expect("run the tests with `cargo concordium test`");
    let deployment = chain.module_deploy_v1(Signer::with_one_key(), ADMIN, module).expect("deploys");
    let init = chain
        .contract_init(Signer::with_one_key(), ADMIN, Energy::from(10_000), InitContractPayload {
            mod_ref: deployment.module_reference,
            init_name: OwnedContractName::new_unchecked("init_attestation_registry".into()),
            param: OwnedParameter::from_serial(&AGENT_REGISTRY).unwrap(),
            amount: Amount::zero(),
        })
        .expect("initializes");
    (chain, init.contract_address)
}

fn payload(registry: ContractAddress, entrypoint: &str, parameter: &impl Serial) -> UpdateContractPayload {
    UpdateContractPayload {
        amount: Amount::zero(),
        address: registry,
        receive_name: OwnedReceiveName::new_unchecked(format!("attestation_registry.{entrypoint}")),
        message: OwnedParameter::from_serial(parameter).unwrap(),
    }
}

fn params(verdict: Verdict) -> AttestParams {
    AttestParams {
        target_chain: SEPOLIA.into(),
        address: ENS.into(),
        code_hash: CODE,
        source_hash: SOURCE,
        verdict,
        agent_registry: AGENT_REGISTRY,
        agent_token_id: 7,
        evidence_uri: "https://example.org/evidence/1.json".into(),
        compiler: "solc 0.8.17+commit.8df45f5f".into(),
    }
}

fn attest_as(
    chain: &mut Chain,
    registry: ContractAddress,
    sender: Address,
    invoker: AccountAddress,
    params: &AttestParams,
) -> Result<ContractInvokeSuccess, ContractInvokeError> {
    chain.contract_update(
        Signer::with_one_key(),
        invoker,
        sender,
        Energy::from(20_000),
        payload(registry, "attest", params),
    )
}

fn attest(chain: &mut Chain, registry: ContractAddress, who: AccountAddress, params: &AttestParams) -> u64 {
    attest_as(chain, registry, Address::Account(who), who, params)
        .expect("attests")
        .parse_return_value()
        .unwrap()
}

/// The error the contract rejected with.
fn rejection(result: Result<ContractInvokeSuccess, ContractInvokeError>) -> Error {
    let error = result.expect_err("the call should be rejected");
    from_bytes(error.return_value().expect("rejected by the contract")).unwrap()
}

fn view<T: Deserial>(chain: &Chain, registry: ContractAddress, entrypoint: &str, parameter: &impl Serial) -> T {
    chain
        .contract_invoke(ADMIN, Address::Account(ADMIN), Energy::from(100_000), payload(registry, entrypoint, parameter))
        .expect("view succeeds")
        .parse_return_value()
        .unwrap()
}

fn for_target(chain: &Chain, registry: ContractAddress, code_hash: Hash, offset: u64, limit: u32) -> AttestationPage {
    let query = TargetQuery { target_chain: SEPOLIA.into(), address: ENS.into(), code_hash, offset, limit };
    view(chain, registry, "attestationsFor", &query)
}

fn by_agent(chain: &Chain, registry: ContractAddress, agent_token_id: u64) -> AttestationPage {
    let query = AgentQuery { agent_registry: AGENT_REGISTRY, agent_token_id, offset: 0, limit: 50 };
    view(chain, registry, "attestationsByAgent", &query)
}

#[test]
fn starts_empty_with_the_creator_as_admin() {
    let (chain, registry) = setup();
    let config: Config = view(&chain, registry, "config", &());
    assert_eq!(config, Config { admin: ADMIN, agent_registry: AGENT_REGISTRY, attestation_count: 0 });
    assert_eq!(for_target(&chain, registry, CODE, 0, 50), AttestationPage { total: 0, attestations: vec![] });
    assert_eq!(view::<Option<Attestation>>(&chain, registry, "getAttestation", &0u64), None);
}

#[test]
fn records_an_attestation_with_the_sender_and_the_block_time() {
    let (mut chain, registry) = setup();
    let input = params(Verdict::FullMatch);
    assert_eq!(attest(&mut chain, registry, ALICE, &input), 0);

    let expected = Attestation {
        id: 0,
        target_chain: input.target_chain.clone(),
        address: input.address.clone(),
        code_hash: CODE,
        source_hash: SOURCE,
        verdict: Verdict::FullMatch,
        agent_registry: AGENT_REGISTRY,
        agent_token_id: 7,
        evidence_uri: input.evidence_uri.clone(),
        compiler: input.compiler.clone(),
        attester: ALICE,
        timestamp: Timestamp::from_timestamp_millis(START),
    };
    assert_eq!(for_target(&chain, registry, CODE, 0, 50), AttestationPage {
        total: 1,
        attestations: vec![expected.clone()],
    });
    assert_eq!(by_agent(&chain, registry, 7).attestations, vec![expected.clone()]);
    assert_eq!(view::<Option<Attestation>>(&chain, registry, "getAttestation", &0u64), Some(expected));
    assert_eq!(view::<Config>(&chain, registry, "config", &()).attestation_count, 1);
}

#[test]
fn logs_an_attested_event_in_a_fixed_byte_layout() {
    let (mut chain, registry) = setup();
    let update =
        attest_as(&mut chain, registry, Address::Account(ALICE), ALICE, &params(Verdict::Mismatch)).unwrap();
    let events: Vec<_> = update.events().collect();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].0, registry);
    assert_eq!(events[0].1.len(), 1);

    let mut expected = vec![0u8]; // tag: Attested
    expected.extend(0u64.to_le_bytes()); // id
    expected.extend((SEPOLIA.len() as u32).to_le_bytes());
    expected.extend(SEPOLIA.as_bytes());
    expected.extend((ENS.len() as u32).to_le_bytes());
    expected.extend(ENS.as_bytes());
    expected.extend(CODE);
    expected.extend(SOURCE);
    expected.push(2); // verdict: Mismatch
    expected.extend(12802u64.to_le_bytes()); // agent registry index
    expected.extend(0u64.to_le_bytes()); // agent registry subindex
    expected.extend(7u64.to_le_bytes()); // agent token id
    expected.extend(ALICE.0);
    assert_eq!(events[0].1[0].as_ref(), expected.as_slice());

    let decoded: Event = from_bytes(events[0].1[0].as_ref()).unwrap();
    assert!(matches!(decoded, Event::Attested { id: 0, verdict: Verdict::Mismatch, attester: ALICE, .. }));
}

#[test]
fn is_append_only() {
    let (mut chain, registry) = setup();
    assert_eq!(attest(&mut chain, registry, ALICE, &params(Verdict::FullMatch)), 0);
    let first: Option<Attestation> = view(&chain, registry, "getAttestation", &0u64);

    // The same account cannot attest again to the same source for the same code: not with the
    // same verdict, and not to change its mind.
    for verdict in [Verdict::FullMatch, Verdict::Mismatch] {
        let again = attest_as(&mut chain, registry, Address::Account(ALICE), ALICE, &params(verdict));
        assert_eq!(rejection(again), Error::AlreadyAttested);
    }

    // Another account can, and gets the next id. Time has passed; the first record is untouched.
    chain.tick_block_time(Duration::from_seconds(60)).unwrap();
    let mut bobs = params(Verdict::Mismatch);
    bobs.agent_token_id = 8;
    assert_eq!(attest(&mut chain, registry, BOB, &bobs), 1);
    assert_eq!(view::<Option<Attestation>>(&chain, registry, "getAttestation", &0u64), first);

    let page = for_target(&chain, registry, CODE, 0, 50);
    assert_eq!(page.total, 2);
    assert_eq!(page.attestations.iter().map(|a| (a.id, a.attester, a.verdict)).collect::<Vec<_>>(), vec![
        (0, ALICE, Verdict::FullMatch),
        (1, BOB, Verdict::Mismatch)
    ]);
    assert_eq!(page.attestations[1].timestamp, Timestamp::from_timestamp_millis(START + 60_000));

    // The same account may attest to a different source for the same code.
    let mut other_source = params(Verdict::Mismatch);
    other_source.source_hash = [0x51; 32];
    assert_eq!(attest(&mut chain, registry, ALICE, &other_source), 2);
}

#[test]
fn views_filter_by_target_and_by_agent() {
    let (mut chain, registry) = setup();
    attest(&mut chain, registry, ALICE, &params(Verdict::FullMatch));

    let mut other_code = params(Verdict::FullMatch);
    other_code.code_hash = [0xc1; 32];
    attest(&mut chain, registry, ALICE, &other_code);

    let mut other_chain = params(Verdict::FullMatch);
    other_chain.target_chain = "eip155:1".into();
    other_chain.agent_token_id = 9;
    attest(&mut chain, registry, BOB, &other_chain);

    // The registry compares addresses byte for byte: another spelling is another target.
    let mut other_spelling = params(Verdict::FullMatch);
    other_spelling.address = ENS.to_uppercase();
    other_spelling.agent_token_id = 9;
    attest(&mut chain, registry, BOB, &other_spelling);

    let ids = |page: AttestationPage| page.attestations.iter().map(|a| a.id).collect::<Vec<_>>();
    assert_eq!(ids(for_target(&chain, registry, CODE, 0, 50)), vec![0]);
    assert_eq!(ids(for_target(&chain, registry, [0xc1; 32], 0, 50)), vec![1]);
    assert_eq!(ids(for_target(&chain, registry, [0xff; 32], 0, 50)), Vec::<u64>::new());
    assert_eq!(ids(by_agent(&chain, registry, 7)), vec![0, 1]);
    assert_eq!(ids(by_agent(&chain, registry, 9)), vec![2, 3]);
    assert_eq!(ids(by_agent(&chain, registry, 10)), Vec::<u64>::new());

    // The same token id in another agent registry is another agent.
    let elsewhere = AgentQuery {
        agent_registry: ContractAddress { index: 1, subindex: 0 },
        agent_token_id: 7,
        offset: 0,
        limit: 50,
    };
    assert_eq!(view::<AttestationPage>(&chain, registry, "attestationsByAgent", &elsewhere).total, 0);
}

#[test]
fn views_are_paginated() {
    let (mut chain, registry) = setup();
    for index in 0..5u8 {
        let account = AccountAddress([100 + index; 32]);
        chain.create_account(Account::new(account, Amount::from_ccd(1_000)));
        attest(&mut chain, registry, account, &params(Verdict::FullMatch));
    }
    let ids = |offset, limit| {
        let page = for_target(&chain, registry, CODE, offset, limit);
        assert_eq!(page.total, 5);
        page.attestations.iter().map(|a| a.id).collect::<Vec<_>>()
    };
    assert_eq!(ids(0, 2), vec![0, 1]);
    assert_eq!(ids(2, 2), vec![2, 3]);
    assert_eq!(ids(4, 2), vec![4]);
    assert_eq!(ids(5, 2), Vec::<u64>::new());
    assert_eq!(ids(u64::MAX, u32::MAX), Vec::<u64>::new());
    assert_eq!(ids(0, 0), Vec::<u64>::new());
    assert_eq!(ids(0, u32::MAX), vec![0, 1, 2, 3, 4]);
}

#[test]
fn only_the_admin_can_point_to_another_agent_registry() {
    let (mut chain, registry) = setup();
    let other = ContractAddress { index: 99, subindex: 0 };
    let mut set = |who: AccountAddress| {
        chain.contract_update(
            Signer::with_one_key(),
            who,
            Address::Account(who),
            Energy::from(10_000),
            payload(registry, "setAgentRegistry", &other),
        )
    };

    assert_eq!(rejection(set(ALICE)), Error::Unauthorized);
    let update = set(ADMIN).expect("the admin can");
    let events: Vec<_> = update.events().collect();
    let event: Event = from_bytes(events[0].1[0].as_ref()).unwrap();
    assert_eq!(event, Event::AgentRegistryUpdated { agent_registry: other });
    assert_eq!(view::<Config>(&chain, registry, "config", &()).agent_registry, other);
}

#[test]
fn enforces_field_limits() {
    let (mut chain, registry) = setup();
    let fields: [(fn(&mut AttestParams) -> &mut String, usize); 4] = [
        (|p| &mut p.target_chain, MAX_CHAIN_LEN),
        (|p| &mut p.address, MAX_ADDRESS_LEN),
        (|p| &mut p.evidence_uri, MAX_EVIDENCE_URI_LEN),
        (|p| &mut p.compiler, MAX_COMPILER_LEN),
    ];
    for (index, (field, max)) in fields.into_iter().enumerate() {
        // Each case is its own claim, so that only the field under test can cause a rejection.
        let mut input = params(Verdict::FullMatch);
        input.source_hash = [index as u8; 32];

        *field(&mut input) = "x".repeat(max + 1);
        let too_long = attest_as(&mut chain, registry, Address::Account(ALICE), ALICE, &input);
        assert_eq!(rejection(too_long), Error::FieldTooLong, "field {index} over its limit");

        *field(&mut input) = "x".repeat(max);
        attest_as(&mut chain, registry, Address::Account(ALICE), ALICE, &input)
            .unwrap_or_else(|_| panic!("field {index} at its limit is accepted"));
    }
}

#[test]
fn rejects_an_empty_chain_or_address_but_allows_empty_evidence_and_compiler() {
    let (mut chain, registry) = setup();
    for field in [(|p| &mut p.target_chain) as fn(&mut AttestParams) -> &mut String, |p| &mut p.address] {
        let mut input = params(Verdict::FullMatch);
        field(&mut input).clear();
        let empty = attest_as(&mut chain, registry, Address::Account(ALICE), ALICE, &input);
        assert_eq!(rejection(empty), Error::EmptyField);
    }
    let mut bare = params(Verdict::Error);
    bare.evidence_uri.clear();
    bare.compiler.clear();
    assert_eq!(attest(&mut chain, registry, ALICE, &bare), 0);
}

#[test]
fn rejects_a_contract_as_attester() {
    let (mut chain, registry) = setup();
    let from_contract = attest_as(&mut chain, registry, Address::Contract(registry), ALICE, &params(Verdict::FullMatch));
    assert_eq!(rejection(from_contract), Error::OnlyAccount);
}

#[test]
fn rejects_a_malformed_parameter() {
    let (mut chain, registry) = setup();
    let malformed = chain.contract_update(
        Signer::with_one_key(),
        ALICE,
        Address::Account(ALICE),
        Energy::from(10_000),
        payload(registry, "attest", &[1u8, 2, 3]),
    );
    assert_eq!(rejection(malformed), Error::ParseParams);
}

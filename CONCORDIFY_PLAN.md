# Concordify — Concordium Trusted Agents Hackathon Build Planı

> **Hackathon:** Encode Club × Concordium Trusted Agents Hackathon
> **Final submission:** Çarşamba 9 Aralık 23:59 UTC = **Perşembe 10 Aralık 02:59 (TR)**
> **Office hours:** Cuma 4 Aralık ve Salı 8 Aralık, 15:00 UTC (18:00 TR) — Concordium Discord
> **Ağ:** Sadece Concordium **testnet** (+ Ethereum **Sepolia**, sadece okuma)
> **Proje adı:** Concordify (öneri — Sorofy / Arkify / Solofy serisinin devamı; istersen değiştir)

---

## 0. Claude Code'a ilk mesaj (kopyala-yapıştır)

```
Bu repoda CONCORDIFY_PLAN.md dosyası var. Bu dosya projenin tek doğruluk kaynağı.
1. Dosyanın tamamını oku.
2. Bölüm 11'deki çalışma kurallarına harfiyen uy.
3. Phase 0'dan başla. Kod yazmadan önce Phase 0 için yapacaklarını kısa bir plan olarak sun ve onayımı bekle.
4. Her fazın sonunda: neyi çalıştırdığını (komut + çıktı özeti), hangi tx hash'lerini ürettiğini ve kabul kriterlerinden hangilerinin geçtiğini raporla.
Concordium API isimlerini tahmin etme: MCP tools/list, kontrat schema'sı veya SDK type'larından doğrula.
```

---

## 1. Hedef ve tek cümlelik iddia

**İddia:** *"Concordium bir agent'ın kim olduğunu kanıtlıyor. Concordify ise agent'ın dokunduğu kontratın ne olduğunu — ve buna kimin kefil olduğunu — kanıtlıyor."*

Fikir (Sorofy ve Arkify'dan, sadece fikir olarak): Bir kontratın on-chain kodunun, iddia edilen source'tan derlendiğini birden fazla bağımsız verifier kanıtlar; tek bir operatöre güvenilmez.

**Bu versiyonda yeni olan (v3):** "Verifier'a neden güveneyim?" sorusunun cevabı:

| Versiyon | Verifier dürüstlüğünün dayanağı |
|---|---|
| Sorofy (Stellar) | Ekonomik: stake + slash |
| Arkify (Arkiv) | Sosyal: okuyucu kime güveneceğini seçer (`$creator`) |
| **Concordify (Concordium)** | **Kimlik / hesap verebilirlik:** her verifier, Agent Registry'de kayıtlı, Verified by Concordium badge'li bir AI agent. Arkasında Concordium ID ile doğrulanmış bir insan var. Yalan söyleyen verifier'ın attestation'ı zincirde kalıcı ve bir hesaba, o hesap da bir kimliğe bağlı. |

**Akış tek cümlede:** Bir agent (ör. Sepolia'da işlem yapan bir trading agent), bir kontrata dokunmadan önce Concordify verifier agent'larına x402 ile para ödeyip doğrulama ister. Verifier'lar source'u yeniden derleyip on-chain kodla karşılaştırır, sonucu Concordium'daki attestation registry kontratına yazar. Gate, sadece badge'i geçerli ve birbirinden farklı sahipleri olan en az 2 verifier "match" dediyse ve kimse "mismatch" demediyse işleme izin verir.

---

## 2. Hackathon gereksinimleri → planda karşılığı

| Gereksinim / Jüri kriteri | Planda nasıl karşılanıyor |
|---|---|
| Concordium testnet'te çalışmalı | Attestation registry kontratı, agent kayıtları, x402 ödemeleri testnet'te |
| En az bir Concordium bileşenini anlamlı kullanmalı | Agent Registry (CIS-8004) + badge, CIS-8 (Ethereum key binding), x402 + sponsored tx, Concordium ID (IdP credential kontrolü), kendi Rust kontratımız, MCP. Stretch: PLT stablecoin |
| **Depth of integration** | Badge sadece gösterilmiyor; verdict hesabının parçası. Verifier'lar ve requester'lar badge ile kontrol ediliyor. Ödeme agent kimliğine bağlı |
| **Credible path to production** | `docs/path-to-production.md` (Phase 7) |
| **It works** (uçtan uca demo) | `pnpm e2e` + demo video |
| **Usefulness** | Gerçek problem: kod ile iddia edilen source'un uyuşmaması (Stellar Lab'in malicious WASM'a "build verified" rozeti göstermesi örneği, Arkify README'sinden) |
| Submission içeriği | Açıklama + public repo + ≤3 dk demo video + CCDExplorer linkleri + path to production (Bölüm 12) |

---

## 3. Konumlandırma (rakipler)

GitHub'da bu hackathon için açılmış repoların çoğu aynı kalıbı izliyor: "x402 ile ücret alan, badge'li bir agent" (VeriFact, TrueAgent, ProofSight, Concordium Verified Agent…). VerifiedCounterparty ise "doğrulanmamış agent'a ödeme yapma" guard'ı yapıyor.

**Farkımız:** Onlar *agent'ı* doğruluyor, biz agent'ın etkileşime girdiği *kodu* doğruluyoruz — ve bunu, kendisi hesap verebilir agent'lardan oluşan bir verifier ağıyla yapıyoruz. README'nin ilk paragrafı bu farkı söylemeli. Rakip isimleri README'de geçmeyecek.

---

## 4. Mimari

```mermaid
flowchart LR
  subgraph Requester["Requester agent (Sepolia trading agent)"]
    R1[Gate: kontrata dokunmadan önce sor]
  end
  subgraph Verifiers["Verifier agents a, b, c + demo-only evil"]
    V1[HTTP /verify — x402 paywall]
    V2[EVM engine: solc recompile + bytecode compare]
    V3[Attestation writer]
  end
  subgraph Concordium["Concordium testnet"]
    AR[(CIS-8004 Agent Registry)]
    K8[(CIS-8 External Key Registry)]
    REG[(Concordify attestation-registry kontratı)]
    FAC[x402 facilitator — sponsored tx]
  end
  ETH[(Sepolia eth_getCode)]
  subgraph Readers["Okuyucular: CLI, MCP server, web"]
    D[computeVerdict: badge + IdP + distinct owners]
  end

  R1 -- "1. POST /verify" --> V1
  V1 -- "2. 402 Payment Required" --> R1
  R1 -- "3. x402 ödeme (sponsored)" --> FAC
  FAC --> V1
  V1 --> V2
  ETH --> V2
  V2 --> V3
  V3 -- "4. attest()" --> REG
  REG --> D
  AR --> D
  K8 --> D
  D -- "5. Verified / Disputed / Unverified" --> R1
```

### Bileşenler

1. **attestation-registry kontratı (Rust, concordium-std)** — append-only. Düzenleme yok, silme yok.
   - `attest(params)`: `target_chain` (CAIP-2), `address`, `code_hash` (32B), `source_hash` (32B), `verdict` (FullMatch | PartialMatch | Mismatch | Error), `agent_registry` (ContractAddress), `agent_token_id` (u64), `evidence_uri`, `compiler`. Timestamp kontrat tarafından eklenir. Sender bir account olmalı.
   - Event: `Attested { id, target_chain, address, code_hash, source_hash, verdict, agent_token_id, attester }`. Bu event'ler audit trail'dir ve CCDExplorer'da görünür.
   - View'lar: `attestations_for(target_chain, address, code_hash)`, `attestations_by_agent(token_id)`, `config`.
   - Admin: `set_agent_registry` (testnet CIS-8004 adresi).
   - **On-chain ownership check:** `attest` içinde CIS-8004 kontratı çağrılıp sender'ın `agent_token_id`'nin sahibi olduğu ve agent'ın Active olduğu kontrol edilir. Phase 0 spike'ında CIS-8004'ün gerçek view entrypoint'leri doğrulanmadan bu yazılmaz. Mümkün değilse kontrol read-time'a taşınır ve `docs/friction.md`'ye yazılır.

2. **Verifier agent servisi (TypeScript)** — `pnpm verifier --name verifier-a`
   - `POST /verify {chain_id, address, source}`: x402 paywall (exact scheme, testnet CCD).
   - Ödeme gelince: Arkify engine ile recompile + compare → `attest()` tx → cevap olarak `{verdict, code_hash, source_hash, attest_tx, explorer_url}` döner.
   - Spam kontrolü: sadece badge'i geçerli requester'lara hizmet verilir (requester'ın badge'i header'da gelir ve `check_badge` ile doğrulanır).
   - Aynı (code, source) için daha önce attestation varsa yeniden derlemeden mevcut kaydı döndürür (ücretsiz cache read).

3. **Agent Card'lar + badge** — 4 verifier (a, b, c, evil) + 1 requester. Her birinin Agent Card'ı (ERC-8004 + A2A) stabil bir URL'de host edilir, SHA-256'sı on-chain'e yazılır, `check_badge` → `badge_valid: true`. Card'da `x402Support: true` ve `skills: [{id: "verify-contract-source"}]` bulunur.

4. **Requester agent (demo consumer)** — Sepolia'daki bir kontratla işlem yapmadan önce Concordify'a sorar.
   - Ethereum adresi CIS-8 ile Concordium hesabına bağlanır ve CIS-8004'e `Cis8` external reference olarak eklenir. Bu, "Ethereum'daki agent'ın arkasında doğrulanmış insan var" demektir.
   - Gate: `Verified` → işleme devam. `Disputed`, `Mismatch` veya `Unverified` → reddet ve nedenini yazdır.

5. **@concordify/core** — tip'ler, CAIP yardımcıları, registry okuma, badge/IdP kontrolü, `computeVerdict`.
   - **Verdict kuralları (Arkify'daki computeVerdict mantığı):** attestation'lar `source_hash`'e göre gruplanır. Bir attestation ancak şu koşulların hepsi sağlanırsa sayılır:
     (a) attester, `agent_token_id`'nin on-chain sahibi;
     (b) agent Active;
     (c) badge geçerli (card hash eşleşiyor);
     (d) sahip hesabın bir IdP credential'ı var;
     (e) registry okuyucunun güvendiği registry'ler arasında.
     Sayım **farklı sahip hesaplara** göre yapılır. ≥2 match ve 0 mismatch → `Verified`. Aynı source için match ve mismatch birlikte varsa → `Disputed`. Sadece 1 match → `WeaklyVerified`. Sadece mismatch → `Mismatch`. Hiç attestation yoksa → `Unverified`.

6. **CLI** — `pnpm concordify check <chainId> <address>`. Exit kodları: 0 = Verified, 1 = değil, 2 = Disputed, 3 = cevap verilemedi.

7. **MCP server** — tool'lar: `check_contract`, `request_verification` (x402 öder), `list_verifiers`. Brief'in "your existing framework" maddesine uyuyor; herhangi bir MCP agent'ı kullanabilir.

8. **Web (static, backend yok)** — adres gir → verdict, attestation listesi, her verifier'ın badge'i, sahip hesabı ve IdP'si, CCDExplorer linkleri. Bir de "Verify this without us" bölümü (okuyucunun sayfaya güvenmeden kontrol edebileceği, birebir çalıştırılabilir sorgular).

### Demo senaryosu (e2e'nin de test ettiği)

- **Doğru kontrat:** ENS registry, Sepolia `0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e`. Gerçek source için 3 dürüst verifier match der → `Verified` → requester işleme devam eder.
- **Tampered source:** Tek token değiştirilmiş kopya (`owner == msg.sender` → `owner == tx.origin`). Dürüst verifier'lar mismatch der, evil match der → `Disputed`. UI, evil'in sahip hesabını ve IdP'sini gösterir: "bu iddianın arkasındaki hesap verebilir taraf".
- **Doğrulanmamış kontrat:** Hiç attestation yok → `Unverified` → gate reddeder.

---

## 5. Kapsam

**MVP (mutlaka bitmeli):** attestation-registry kontratı · 4 verifier + 1 requester kaydı ve badge'leri · x402 ücretli `/verify` (testnet CCD) · `computeVerdict` + CLI · requester gate · `pnpm e2e` · README + path to production + demo video.

**Stretch (sırayla, zaman kalırsa):**
1. On-chain ownership check (`attest` içinde CIS-8004'e cross-contract çağrı)
2. MCP server
3. Static web UI
4. x402'de testnet PLT stablecoin (EURR veya USDR) ile ödeme
5. **Concordium-native hedef:** Concordium smart contract modüllerini `cargo concordium verify-build` ile doğrulamak. Concordium'un kendi verifiable build desteği var; bu sayede "Concordium'un kendi kontratlarını da doğruluyoruz" denebilir.

**Kapsam dışı:** mainnet · proxy resolve · Vyper · slash/stake · kendi Verify & Access entegrasyonumuz (path to production'da anlatılır).

---

## 6. Sabit teknik gerçekler (Phase 0'da doğrulanacak)

Aşağıdakiler dokümantasyondan ve diğer testnet projelerinden toplandı. **Claude Code her birini kodda kullanmadan önce doğrulamalı.**

| Konu | Değer | Doğrulama yolu |
|---|---|---|
| Testnet CAIP-2 | `ccd:4221332d34e1694168c2a0c0b3fd0f27` | gRPC'den genesis hash |
| Mainnet CAIP-2 (referans) | `ccd:9dd9ca4d19e9393877d2c44b70f89acb` | — |
| CIS-8004 testnet | `<12802,0>` (diğer testnet projelerinde geçiyor) | MCP `contract_info` (`network: "testnet"`) |
| CIS-8 testnet | `<12801,0>` | MCP `contract_info` |
| Mainnet (referans) | CIS-8004 `<10082,0>`, CIS-8 `<10081,0>` | docs |
| Agent Registry MCP | `https://agent-registry-mcp.concordium.com/mcp`. Her tool `network` parametresi alır, **default `devnet`** — her çağrıda `network: "testnet"` açıkça verilmeli | `tools/list` |
| Badge REST | `GET /v1/check-badge/{badge}?network=testnet`, `GET /v1/get-badge-JSON/{badge}`, `GET /v1/verify-agent-card/{badge}`, `GET /v1/build-set-agent-uri/{badge}` | `/openapi.json` |
| Indexer | `agent-registry-indexer.concordium.com` (`/agents`, `/agents/:token_id`) | health endpoint |
| gRPC testnet | `grpc.testnet.concordium.com:20000` (tahmin) | SDK ile `getConsensusStatus` |
| npm | `@concordium/web-sdk`, `@x402/concordium`, `@modelcontextprotocol/sdk` | `npm view` |
| Rust | `concordium-std`, `cargo-concordium` | `cargo concordium --version` |
| Explorer | `https://ccdexplorer.io/testnet/...` (instance / transaction / account) | tarayıcı |

**Bilinen tuzaklar (dokümandan):**
- Write işlemlerinde MCP `build_*` tool'ları sadece `{hex, schema_json}` döndürür. İmza ve gönderim bizim tarafımızda.
- Agent Card'ın tek bir byte'ı bile değişirse hash bozulur ve `setAgentURI` yeniden yapılmalı.
- `Cis10` external reference canlı deployment'ta bozuk; `Cis8` kullanılmalı.
- `transfer` ve `revoke`, `external_reference`'ı ve `agentWallet`'ı sıfırlar.
- `agentWallet` metadata key'i rezerve; `build_set_metadata` bu key'i reddeder.
- x402 facilitator için **3 ayrı fonlanmış hesap** gerekir (payer, payee, sponsor). Sponsor, gönderen ya da alıcı olamaz.
- Testnet IdP'ler kimliği belge kontrolü yapmadan verir. Bu durum README'de dürüstçe belirtilmeli (mekanizma kanıtlanıyor, mainnet'te aynı credential gerçek KYC demek).

---

## 7. Repo yapısı

```
concordify/
  contracts/attestation-registry/   # Rust, concordium-std — YENİ
  packages/engine/                  # Arkify'dan alındı (pre-existing, bkz. README) — EVM solc verify
  packages/core/                    # tipler, CAIP, registry okuma, badge/IdP, computeVerdict — YENİ
  packages/verifier/                # x402 paywall + engine + attest writer — YENİ
  packages/requester/               # demo consumer agent + gate — YENİ
  packages/facilitator/             # self-hosted x402 facilitator (sponsored) — YENİ
  packages/cli/                     # concordify check — YENİ
  packages/mcp/                     # (stretch) MCP server
  apps/web/                         # (stretch) static UI
  agent-cards/                      # host edilen Agent Card JSON'ları (byte-stable)
  scripts/                          # spike, register-agent, badge, e2e, fund-check
  docs/
    architecture.md
    friction.md                     # Concordium ile ilgili sürtünmeler (jüri feedback'i sever)
    evidence.md                     # her iddia → komut veya tx hash
    path-to-production.md
  .secrets/                         # wallet export JSON'ları — GITIGNORED
  .env.example
  CONCORDIFY_PLAN.md
```

Dil: TypeScript (pnpm workspace, Node ≥22) + Rust (sadece kontrat). Repo içindeki **her şey İngilizce** (kod, README, docs, commit mesajları).

---

## 8. Fazlar

Her faz: **Görevler → Kabul kriterleri → Kanıt** (`docs/evidence.md`'ye yazılır).

### Phase 0 — Setup ve spike (2 Aralık)
**Görevler**
- Repo iskeleti, pnpm workspace, `.gitignore` (`.secrets/`, `.env`), `.env.example`.
- Arkify `packages/engine`'i kopyala (kaynak: `erdemasik001/arkify` @ `b70128b`). `README > Pre-existing work`'e commit hash ile not düş.
- `scripts/spike.ts`:
  1. MCP `contract_info` + `agent_registry_capabilities` (`network: "testnet"`) → testnet adreslerini doğrula, `docs/friction.md`'ye yaz.
  2. `.secrets/`'taki wallet export'larını `@concordium/web-sdk` ile yükle → her hesap için bakiye ve credential bilgisi (IdP index).
  3. Bir test agent'ı uçtan uca kaydet: `build_agent_card` → card'ı host et → `build_register` → imzala/gönder → `check_badge` = valid.
  4. CIS-8004 modülünün embedded schema'sından view entrypoint isimlerini çıkar (owner ve status için). Stretch 1 bunun sonucuna göre karar verecek.
  5. `@x402/concordium` ile 0.01 CCD'lik tek bir sponsored ödeme (payer → payee, sponsor ayrı).

**Kabul:** testnet adresleri doğrulandı · 1 agent kayıtlı ve badge valid · 1 x402 ödemesi finalized · hepsi CCDExplorer linkiyle `evidence.md`'de.

### Phase 1 — attestation-registry kontratı (3 Aralık)
**Görevler:** Bölüm 4 → Bileşen 1'deki kontrat. Unit testler: attest OK · event formatı · append-only (aynı id üzerine yazılamaz) · view filtreleri · admin olmayan `set_agent_registry` reddedilir · parametre limitleri (URI uzunluğu vb.). Schema embed edilmiş verifiable build: `cargo concordium build --verifiable docker.io/concordium/verifiable-sc:<versiyon> -e`. Testnet'e deploy + init.
**Kabul:** `cargo concordium test` yeşil · instance adresi `evidence.md`'de · bir dummy `attest` tx'i CCDExplorer'da event ile görünüyor.

### Phase 2 — Verifier servisi (4 Aralık)
**Görevler:** `packages/verifier`: HTTP server, x402 paywall (exact, CCD), engine çağrısı, `attest()` yazımı, cache read, requester badge kontrolü, rate limit (requester başına saatte 30). `packages/facilitator`: `@x402/concordium` ile self-hosted, sponsored.
**Kabul:** `curl` ile ödeme yapmayan istek 402 alıyor · ödeme yapan istek attestation tx hash'i alıyor · badge'siz requester 403 alıyor.
**Not:** 18:00 TR office hours — açık soruları buraya getir (Bölüm 13).

### Phase 3 — Agent kayıtları + core/verdict + CLI (5 Aralık)
**Görevler:** 4 verifier + 1 requester için `scripts/register-agent.ts` (card üretimi → host → register → setAgentURI → `check_badge`). Requester'ın Ethereum adresi için CIS-8 binding + `Cis8` external reference. `packages/core`: registry okuma + badge/IdP filtresi + `computeVerdict` (Arkify'dan **mantık** olarak, kod kopyası değil) + unit testler. `packages/cli`.
**Kabul:** 5 badge'in hepsi valid · `concordify check` üç demo kontratında beklenen sonucu veriyor (`Verified` / `Disputed` / `Unverified`) · verdict unit testleri yeşil.

### Phase 4 — Requester gate + e2e (6 Aralık)
**Görevler:** `packages/requester`: kontrata dokunmadan önce `/verify` (x402 öder) → verdict → izin/ret. `scripts/e2e.ts`: 3 dürüst + evil verifier'ı ayağa kaldır, Bölüm 4'teki üç senaryoyu koş, sonuçları zincirden geri okuyup assert et.
**Kabul:** `pnpm e2e` sıfırdan tek komutla yeşil. Her senaryonun x402 ödeme tx'i ve attestation tx'i `evidence.md`'de.

### Phase 5 — Stretch 1–3 (7 Aralık)
Sırayla: on-chain ownership check → MCP server → static web. Her biri ayrı commit; biri bitmeden diğerine geçilmez.
**Kabul:** Hangisi yapıldıysa kendi testi veya ekran kanıtı var. Yapılamayanlar README'de "roadmap" altında listelenir.

### Phase 6 — Stretch 4–5 + hardening (8 Aralık)
PLT ödemesi; `cargo concordium verify-build` hedefi; hata durumları (RPC down → fail closed); secrets taraması (`git log -p | grep -i key` vb.).
**Not:** 18:00 TR office hours.

### Phase 7 — Teslim (9 Aralık)
README (bölüm sırası: problem → v3 farkı → nasıl çalışır → Concordium bileşenleri tablosu → dene → kendin oku → evidence → limitler → pre-existing work → AI assistance), `docs/path-to-production.md`, `docs/architecture.md`, demo video, Encode submission. **Hedef: 9 Aralık 22:00 TR'de submit edilmiş olmak** (deadline'a 5 saat buffer).

---

## 9. Takvim (TR saati)

| Gün | Tarih | Faz |
|---|---|---|
| Çar | 2 Ara | Phase 0 (+ Encode proje sayfası, hesaplar — Bölüm 13) |
| Per | 3 Ara | Phase 1 |
| Cum | 4 Ara | Phase 2 · 18:00 office hours |
| Cmt | 5 Ara | Phase 3 |
| Paz | 6 Ara | Phase 4 — **MVP burada bitmiş olmalı** |
| Pzt | 7 Ara | Phase 5 |
| Sal | 8 Ara | Phase 6 · 18:00 office hours |
| Çar | 9 Ara | Phase 7 · 22:00'de submit |
| Per | 10 Ara | 02:59 resmi deadline |

---

## 10. Geride kalınırsa kesilecekler (bu sırayla)

1. Stretch 5 → 4 → 3 → 2 → 1
2. Evil verifier → `Disputed` senaryosu verdict unit testi + kısa bir script ile gösterilir; 4. agent kaydı atlanır
3. Rate limit ve cache → README limitlerine yazılır

**Asla kesilmeyecekler:** kontrat · badge'li verifier'lar · gerçek x402 ödemesi · `Verified` / `Unverified` senaryoları · demo video · path to production.

---

## 11. Claude Code çalışma kuralları

1. **Plan → onay → uygula.** Her faza başlamadan kısa bir plan sun, onay bekle. Faz içinde kapsam değişecekse dur ve sor.
2. **Tahmin yok.** Concordium entrypoint, tool, parametre veya adres isimlerini dokümandan, `tools/list`'ten, schema'dan veya SDK type'larından doğrula. Doküman ile gerçek farklıysa `docs/friction.md`'ye yaz (tarih + ne beklendi + ne oldu).
3. **Çalıştırmadan "bitti" deme.** Her iddia `docs/evidence.md`'de bir komuta veya CCDExplorer linkine bağlanır. Kısmen bittiyse "partly" yaz ve eksik parçayı adıyla söyle.
4. **Secrets.** Private key, wallet export ve `.env` asla commit edilmez, log'a yazılmaz, çıktıda gösterilmez. Script'ler sadece adres yazdırır. Her commit öncesi staged dosyalarda key pattern taraması yapılır.
5. **Sadece testnet.** Mainnet RPC, mainnet registry veya gerçek fon kullanılmaz.
6. **Commit disiplini.** Küçük, anlamlı commit'ler, her gün en az birkaç tane; son güne tek dev commit bırakılmaz. Commit mesajları İngilizce.
7. **Pre-existing kod işaretlenir.** `packages/engine` dışındaki her şey 2 Aralık 2026 sonrası yazılmış olmalı. Arkify veya Sorofy'den kod kopyalanmaz (engine hariç); sadece fikir ve mantık alınır.
8. **Fail closed.** Registry, gRPC veya badge servisine ulaşılamazsa verdict `Unverified` olur, asla `Verified` olmaz.
9. **Kapsam kontrolü.** Bölüm 5'teki MVP bitmeden stretch'e geçilmez.
10. **Repo dili İngilizce;** benimle (Erdem) yazışma Türkçe.

---

## 12. Submission checklist + demo video

**Encode proje sayfasında:**
- [ ] Açıklama: ne yaptık · nasıl çalışıyor · **kullanılan Concordium bileşenleri listesi** (Agent Registry CIS-8004 + Verified by Concordium badge, CIS-8, x402 + sponsored transactions, Concordium ID credential kontrolü, kendi smart contract'ımız, (+ MCP / PLT yapıldıysa))
- [ ] Public GitHub repo
- [ ] ≤3 dk demo video (YouTube unlisted veya Loom)
- [ ] CCDExplorer linkleri: attestation-registry instance · en az bir attestation tx · en az bir x402 ödeme tx · verifier agent token'ları
- [ ] Path to production

**Path to production başlıkları:** mainnet registry'ye geçiş (mainnet hesapları gerçek KYC'li) · verifier operatör onboarding'i (Verify & Access ile KYB / liveness) · explorer ve cüzdan entegrasyonu (imzalamadan önce kontrol) · fee modeli (x402 ile check başına ücret, cache okuması ücretsiz) · Concordium-native modül doğrulaması · 75M CCD Grants Program başvurusu · bilinen limitler (bir kimlik birden çok hesap açabilir → hesap verebilirlik var ama tam sybil direnci yok; proxy'ler resolve edilmiyor).

**Demo video akışı (~2:30):**
1. 0:00–0:20 — Problem: explorer'daki "verified" rozeti tek bir operatörün veritabanından geliyor.
2. 0:20–0:45 — Requester agent ENS registry'ye dokunmak istiyor → 402 → x402 ödemesi (CCDExplorer'da göster).
3. 0:45–1:15 — 3 verifier attest ediyor → `Verified`. Her verifier'ın badge'ini, sahip hesabını ve IdP'sini göster.
4. 1:15–1:50 — Tampered source → evil match diyor → `Disputed`. Evil'in hesap verebilir sahibini göster: "yalanın arkasında bir kimlik var".
5. 1:50–2:10 — Doğrulanmamış kontrat → gate reddediyor.
6. 2:10–2:30 — "Verify without us" (curl ile zincirden oku) + path to production tek cümle.

---

## 13. Senin yapman gereken manuel işler (Claude Code yapamaz)

**Bugün (2 Aralık):**
- [ ] Encode'da proje sayfasını oluştur. Checkpoint 1 (22 Kasım) kaçtı; Discord'dan geç katılımın sorun olup olmadığını sor.
- [ ] Concordium Browser Wallet (testnet) kur, test identity oluştur.
- [ ] Hesapları aç ve faucet'ten fonla. Toplam 7 hesap: `owner` (deployer/admin) · `verifier-a`, `verifier-b`, `verifier-c` · `evil` · `requester` · `sponsor` (facilitator).
  - **Güçlü demo için:** verifier-a, b, c'yi **3 ayrı test identity** altında aç; mümkünse kulüpten 2 kişi kendi cüzdanlarıyla bir verifier sahibi olsun. Bu "farklı insanlar" iddiasını gerçek kılar.
- [ ] Her hesabın wallet export JSON'ını `.secrets/` klasörüne koy (repo içine değil, gitignored).
- [ ] Requester için bir Sepolia private key oluştur (sadece CIS-8 binding imzası için gerekiyor, ETH gerekmiyor).

**Office hours'a götürülecek sorular (Cuma ve Salı 18:00):**
1. Testnet CIS-8004 / CIS-8 adresleri doğru mu? Bir kontrat içinden CIS-8004'e owner/status sorgusu için hangi view entrypoint kullanılmalı?
2. Hosted bir testnet x402 facilitator var mı, yoksa self-host mu bekleniyor?
3. Badge kontrolünde IdP credential'ını da kontrol etmek beklenen bir pratik mi?
4. Pre-existing bir engine'i (Arkify) kullanmak, açıkça belirtilirse sorun olur mu?

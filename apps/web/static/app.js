/* Concordify explorer — hash-routed, dependency-free.
 *
 * Layout, styles and components come from the Sorofy explorer (see README, Pre-existing work).
 * The data is Concordify's: every verdict is computed by the same checkContract the CLI uses,
 * from attestations on Concordium testnet. Values from the chain (addresses, compiler strings,
 * reasons) are untrusted text, so every interpolated value goes through esc().
 */
(function () {
  "use strict";

  var view = document.getElementById("view");
  var EXPLORER = "https://ccdexplorer.io/testnet";
  var ENS = "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e";
  var DEMOS = [
    { label: "ENS registry", address: ENS, source: "sourcify", note: "true source" },
    { label: "ENS registry", address: ENS, source: "tampered", note: "one token changed" },
    { label: "Multicall3", address: "0xcA11bde05977b3631167028862bE2a173976CA11", source: "any", note: "nobody checked it" },
  ];

  /* ── helpers (from the Sorofy explorer) ────────────────────────────────── */

  function esc(value) {
    if (value === null || value === undefined) return "";
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function get(path) {
    return fetch(path, { headers: { Accept: "application/json" } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok) throw new Error(body.error || "Request failed (" + r.status + ")");
        return body;
      });
    });
  }

  function ago(iso) {
    var then = Date.parse(iso);
    if (isNaN(then)) return iso || "";
    var secs = Math.max(0, (Date.now() - then) / 1000);
    if (secs < 60) return Math.floor(secs) + "s ago";
    if (secs < 3600) return Math.floor(secs / 60) + "m ago";
    if (secs < 86400) return Math.floor(secs / 3600) + "h ago";
    return Math.floor(secs / 86400) + "d ago";
  }

  function shortHash(hex) {
    if (!hex || hex.length <= 20) return hex || "";
    return hex.slice(0, 10) + "…" + hex.slice(-8);
  }

  function icon(name, color, size) {
    var s = size || 30;
    var head =
      '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="' + color + '" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    var body = {
      check: '<path d="M20 6 9 17l-5-5"/>',
      x: '<path d="M18 6 6 18M6 6l12 12"/>',
      clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
      alert: '<path d="M12 9v4M12 17h.01"/><circle cx="12" cy="12" r="9"/>',
      arrow: '<path d="m15 18-6-6 6-6"/>',
      spin: '<path d="M21 12a9 9 0 1 1-6.2-8.6"/>',
    }[name] || "";
    return head + body + "</svg>";
  }

  function stateBlock(iconName, color, title, body) {
    return (
      '<div class="brut-card state">' +
      icon(iconName, color, 32) +
      "<h3>" + esc(title) + "</h3>" +
      "<p>" + esc(body) + "</p>" +
      "</div>"
    );
  }

  function loading() {
    return '<div class="brut-card state"><span class="spin">' +
      icon("spin", "var(--accent)", 32) + "</span><h3>Reading the chain…</h3></div>";
  }

  function tile(label, value) {
    return '<div class="brut-tile"><div class="label">' + esc(label) + '</div><div class="v">' + esc(value) + "</div></div>";
  }

  function setNav(which) {
    var links = document.querySelectorAll("[data-nav]");
    for (var i = 0; i < links.length; i++) {
      if (links[i].getAttribute("data-nav") === which) links[i].setAttribute("aria-current", "page");
      else links[i].removeAttribute("aria-current");
    }
  }

  /* ── verdict vocabulary ────────────────────────────────────────────────── */

  var STATUS = {
    Verified: {
      tone: "ok", icon: "check", color: "var(--ok)",
      blurb: "At least two independent, badged verifier agents rebuilt this source and say it is the code on chain. None says otherwise.",
    },
    WeaklyVerified: {
      tone: "warn", icon: "alert", color: "var(--warn)",
      blurb: "One accountable verifier says this source is the code on chain. Concordify asks for two before calling it verified.",
    },
    Disputed: {
      tone: "danger", icon: "alert", color: "var(--danger)",
      blurb: "Accountable verifiers disagree about this source. Someone is wrong, and their claim is on chain under their account.",
    },
    Mismatch: {
      tone: "danger", icon: "x", color: "var(--danger)",
      blurb: "Accountable verifiers rebuilt this source and it is not the code on chain. Do not trust this source.",
    },
    Unverified: {
      tone: "muted", icon: "clock", color: "var(--ink-3)",
      blurb: "No attestation that counts. Treat the contract as unchecked.",
    },
  };

  function statusPill(status) {
    var s = STATUS[status] || STATUS.Unverified;
    return '<span class="brut-pill" data-tone="' + s.tone + '"><span class="dot"></span>' + esc(status) + "</span>";
  }

  function verdictPill(verdict) {
    var tone = verdict === "Mismatch" ? "danger" : verdict === "Error" ? "muted" : "ok";
    return '<span class="brut-pill" data-tone="' + tone + '"><span class="dot"></span>' + esc(verdict) + "</span>";
  }

  function who(account, names) {
    var name = names && names[account];
    return (name ? name + " · " : "") + shortHash(account);
  }

  /* ── home ──────────────────────────────────────────────────────────────── */

  function hero() {
    return (
      '<section class="hero fade-up">' +
      '<span class="hero__badge mono"><span class="dot"></span>Live on Concordium Testnet</span>' +
      "<h1>Don't trust the badge.<br>" +
      '<span class="sticker">Ask who vouches.</span></h1>' +
      '<p class="hero__sub">Concordium proves who an agent is. Concordify proves what the contract that agent is ' +
      "about to touch actually is. Independent verifier agents rebuild the source, compare it with the code on chain, " +
      "and sign their verdict on Concordium under an account backed by a Concordium ID.</p>" +
      '<form class="searchbar" id="search">' +
      '<input class="brut-input mono" id="q" placeholder="Sepolia contract address, 0x…" ' +
      'aria-label="Sepolia contract address" spellcheck="false" autocomplete="off">' +
      '<select class="brut-input" id="src" aria-label="Which source">' +
      '<option value="any">Any source</option>' +
      '<option value="sourcify">Sourcify source</option>' +
      '<option value="tampered">Tampered source</option>' +
      "</select>" +
      '<button class="brut-btn brut-btn-accent" type="submit">Check</button>' +
      "</form>" +
      '<p class="searchbar__hint">Reading a verdict is free and needs no wallet. Asking for a new check is a ' +
      '<span class="mono">POST /verify</span> to a verifier, paid over x402.</p>' +
      "</section>"
    );
  }

  function demoCards() {
    return (
      '<section class="section"><div class="section__head"><h2>Try the demo</h2>' +
      '<span class="counter mono">03</span></div><div class="cardgrid">' +
      DEMOS.map(function (d) {
        return (
          '<a class="brut-card vcard" href="#/c/' + encodeURIComponent(d.address) + "/" + d.source + '">' +
          '<div class="vcard__top"><span class="brut-pill" data-tone="muted">' + esc(d.note) + "</span></div>" +
          '<div class="vcard__body"><div>' +
          '<div class="label">Sepolia contract</div>' +
          '<div class="vcard__id">' + esc(d.label) + "</div>" +
          '<div class="vcard__hash">' + esc(shortHash(d.address)) + "</div>" +
          "</div></div></a>"
        );
      }).join("") +
      "</div></section>"
    );
  }

  function recentCard(row, names) {
    return (
      '<a class="brut-card vcard" href="#/c/' + encodeURIComponent(row.address) + '/any">' +
      '<div class="vcard__top">' + verdictPill(row.verdict) +
      '<span class="vcard__time">' + esc(ago(row.timestamp)) + "</span></div>" +
      '<div class="vcard__body"><div>' +
      '<div class="label">' + esc(row.targetChain) + "</div>" +
      '<div class="vcard__id">' + esc(shortHash(row.address)) + "</div>" +
      '<div class="vcard__hash">source ' + esc(shortHash(row.sourceHash)) + "</div>" +
      "</div>" +
      '<div class="stat-2up">' +
      '<div><div class="label">Attester</div><div class="v">' + esc(who(row.attester, names)) + "</div></div>" +
      '<div><div class="label">Agent</div><div class="v">#' + esc(row.agentTokenId) + "</div></div>" +
      "</div></div></a>"
    );
  }

  function renderHome() {
    setNav("home");
    view.innerHTML = '<div class="wrap">' + hero() + demoCards() + '<div id="list"></div></div>';
    wireSearch();
    var list = document.getElementById("list");
    list.innerHTML = loading();

    get("/api/recent?limit=12")
      .then(function (data) {
        var items = data.items || [];
        var head =
          '<section class="section"><div class="section__head"><h2>Latest attestations</h2>' +
          '<span class="counter mono">' + esc(String(data.total || 0).padStart(2, "0")) + "</span></div>";
        if (!items.length) {
          list.innerHTML = head + stateBlock("clock", "var(--ink-3)", "Nothing attested yet",
            "Every verdict a verifier signs lands here, whether the source matched or not.") + "</section>";
          return;
        }
        list.innerHTML = head + '<div class="cardgrid">' +
          items.map(function (row) { return recentCard(row, data.names); }).join("") + "</div>" +
          '<p class="searchbar__hint">Read from the attestation registry ' +
          '<a href="' + EXPLORER + "/instance/" + esc(data.registry.index) + "/" + esc(data.registry.subindex) +
          '" target="_blank" rel="noreferrer noopener">&lt;' + esc(data.registry.index) + "," +
          esc(data.registry.subindex) + "&gt;</a> on Concordium testnet. It is append-only.</p></section>";
      })
      .catch(function (err) {
        list.innerHTML = stateBlock("alert", "var(--danger)", "Could not read the registry", err.message);
      });
  }

  function wireSearch() {
    var form = document.getElementById("search");
    if (!form) return;
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var q = document.getElementById("q").value.trim();
      var src = document.getElementById("src").value;
      if (q) location.hash = "#/c/" + encodeURIComponent(q) + "/" + src;
    });
  }

  /* ── one contract ──────────────────────────────────────────────────────── */

  function attestationRow(a, names) {
    var reasons = a.excludedBecause || [];
    return (
      '<div class="brut-card vcard">' +
      '<div class="vcard__top">' + verdictPill(a.verdict) +
      (a.counts
        ? '<span class="brut-pill" data-tone="ok">counts</span>'
        : '<span class="brut-pill" data-tone="muted">not counted</span>') +
      "</div>" +
      '<div class="vcard__body"><div>' +
      '<div class="label">Attester</div>' +
      '<div class="vcard__id">' + esc(who(a.attester, names)) + "</div>" +
      '<div class="vcard__hash">' +
      '<a href="' + EXPLORER + "/account/" + esc(a.attester) + '" target="_blank" rel="noreferrer noopener">account on CCDExplorer</a>' +
      "</div>" +
      (reasons.length ? '<p class="searchbar__hint">' + esc(reasons.join("; ")) + "</p>" : "") +
      "</div>" +
      '<div class="stat-2up">' +
      '<div><div class="label">Agent</div><div class="v">#' + esc(a.agentTokenId) + "</div></div>" +
      '<div><div class="label">Attestation</div><div class="v">#' + esc(a.id) + "</div></div>" +
      "</div></div></div>"
    );
  }

  function renderCheck(address, source) {
    setNav("");
    view.innerHTML =
      '<div class="wrap wrap--narrow"><a class="backlink" href="#/">' +
      icon("arrow", "currentColor", 15) + "Back to explorer</a><div id=\"d\"></div></div>";
    var d = document.getElementById("d");
    d.innerHTML = loading();

    get("/api/check?address=" + encodeURIComponent(address) + "&source=" + encodeURIComponent(source))
      .then(function (data) {
        var r = data.result;
        if (!r.answered) {
          d.innerHTML =
            '<div class="brut-card-2 status-panel fade-up"><div class="status-panel__icon">' +
            icon("alert", "var(--danger)") + "</div><div><h2>No answer</h2>" +
            "<p>Something Concordify must read could not be read, so this contract must be treated as unverified. " +
            esc(r.error) + "</p>" +
            '<div class="status-panel__pills">' + statusPill("Unverified") + "</div></div></div>";
          return;
        }
        var s = STATUS[r.status] || STATUS.Unverified;
        var html =
          '<div class="brut-card-2 status-panel fade-up">' +
          '<div class="status-panel__icon">' + icon(s.icon, s.color) + "</div>" +
          "<div><h2>" + esc(r.status) + "</h2><p>" + esc(s.blurb) + "</p>" +
          '<div class="status-panel__pills">' + statusPill(r.status) +
          '<span class="brut-pill" data-tone="muted">' + esc(r.attestationCount) + " attestation(s) about this code</span>" +
          "</div></div></div>";

        html += '<div class="tilegrid">';
        html += tile("Contract", data.target.address);
        html += tile("Chain", data.target.targetChain + " (Sepolia)");
        html += tile("Deployed code hash (keccak256)", r.codeHash);
        html += tile("Source", data.sourceNote || "any source anyone has attested");
        if (data.sourceHash) html += tile("Source hash (sha256 of canonical JSON)", data.sourceHash);
        html += tile("Counted only if", "the attester owns its agent · agent active · badge valid · owner holds a valid Concordium ID credential · registry trusted");
        html += "</div>";

        (r.bySource || []).forEach(function (group) {
          html +=
            '<section class="section"><div class="section__head"><h2>Source ' + esc(shortHash(group.sourceHash)) + "</h2>" +
            statusPill(group.status) + "</div>" +
            '<p class="searchbar__hint">Matched by ' + esc(group.matchedBy.length) + " account(s), mismatched by " +
            esc(group.mismatchedBy.length) + ". Counted per distinct account.</p>" +
            '<div class="cardgrid">' + group.attestations.map(function (a) { return attestationRow(a, data.names); }).join("") +
            "</div></section>";
        });
        if (!(r.bySource || []).length) {
          html += stateBlock("clock", "var(--ink-3)", "Nobody has attested this yet",
            "Pay a verifier agent over x402 to rebuild the source; its verdict will appear here.");
        }

        var cli = "pnpm concordify check 11155111 " + data.target.address + (data.source !== "any" ? " --source " + data.source : "");
        html +=
          '<div class="brut-card logbox"><div class="label">Verify this without us</div><pre id="cli"></pre></div>';
        d.innerHTML = html;
        document.getElementById("cli").textContent =
          cli + "\n# reads the same attestations from registry <" + data.registry.index + "," + data.registry.subindex +
          "> and recomputes the verdict\n# exit 0 Verified · 1 not verified · 2 Disputed · 3 no answer";
      })
      .catch(function (err) {
        d.innerHTML = stateBlock("alert", "var(--danger)", "Could not check this contract", err.message);
      });
  }

  /* ── verifiers ─────────────────────────────────────────────────────────── */

  function renderVerifiers() {
    setNav("verifiers");
    view.innerHTML =
      '<div class="wrap wrap--narrow"><div class="section__head"><h2>Accountable agents</h2></div>' +
      '<p class="searchbar__hint">Each is a CIS-8004 agent on Concordium testnet with a Verified by Concordium badge. ' +
      "Its owner account holds an identity credential, so every attestation it signs leads back to an accountable party.</p>" +
      '<div id="a"></div></div>';
    var a = document.getElementById("a");
    a.innerHTML = loading();

    get("/api/agents")
      .then(function (rows) {
        a.innerHTML = '<div class="cardgrid">' + rows.map(function (row) {
          var badge = row.badgeValid === true
            ? '<span class="brut-pill" data-tone="ok"><span class="dot"></span>Badge valid</span>'
            : row.badgeValid === false
              ? '<span class="brut-pill" data-tone="danger"><span class="dot"></span>Badge invalid</span>'
              : '<span class="brut-pill" data-tone="muted"><span class="dot"></span>Badge unknown</span>';
          return (
            '<div class="brut-card vcard">' +
            '<div class="vcard__top">' + badge + '<span class="vcard__time">agent #' + esc(row.tokenId) + "</span></div>" +
            '<div class="vcard__body"><div>' +
            '<div class="label">' + esc(row.name === "requester" ? "Requester" : "Verifier") + "</div>" +
            '<div class="vcard__id">' + esc(row.name) + "</div>" +
            '<div class="vcard__hash"><a href="' + EXPLORER + "/account/" + esc(row.account) +
            '" target="_blank" rel="noreferrer noopener">' + esc(shortHash(row.account)) + "</a></div>" +
            "</div>" +
            '<div class="stat-2up">' +
            '<div><div class="label">Badge</div><div class="v">' + esc(row.tokenAddress || "—") + "</div></div>" +
            '<div><div class="label">Card</div><div class="v">' +
            (row.agentUri ? '<a href="' + esc(row.agentUri) + '" target="_blank" rel="noreferrer noopener">agent card</a>' : "—") +
            "</div></div></div></div></div>"
          );
        }).join("") + "</div>";
      })
      .catch(function (err) {
        a.innerHTML = stateBlock("alert", "var(--danger)", "Could not read the agents", err.message);
      });
  }

  /* ── routing ───────────────────────────────────────────────────────────── */

  function route() {
    var hash = location.hash || "#/";
    var check = hash.match(/^#\/c\/([^/]+)(?:\/(any|sourcify|tampered))?$/);
    window.scrollTo(0, 0);
    if (hash === "#/verifiers") return renderVerifiers();
    if (check) return renderCheck(decodeURIComponent(check[1]), check[2] || "any");
    renderHome();
  }

  /* ── mobile menu (from the Sorofy explorer) ────────────────────────────── */

  var header = document.querySelector(".site-header");
  var toggle = document.getElementById("navtoggle");

  function setMenu(open) {
    if (!header || !toggle) return;
    header.classList.toggle("nav-open", open);
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  }

  if (toggle) {
    toggle.addEventListener("click", function (e) {
      e.stopPropagation();
      setMenu(header.className.indexOf("nav-open") === -1);
    });
    document.addEventListener("click", function (e) {
      if (header.classList.contains("nav-open") && !header.contains(e.target)) setMenu(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") setMenu(false);
    });
    var nav = document.getElementById("sitenav");
    if (nav) nav.addEventListener("click", function () { setMenu(false); });
  }

  window.addEventListener("hashchange", function () {
    setMenu(false);
    route();
  });
  route();
})();

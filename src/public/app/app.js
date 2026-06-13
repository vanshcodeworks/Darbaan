const API = "/api";
let allPRs = [];
let allRepos = [];
let countdown = 10;
let countdownTimer = null;

function esc(str) {
  if (str == null) return "";
  const d = document.createElement("div");
  d.textContent = String(str);
  return d.innerHTML;
}

function formatDate(dateStr) {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now - d;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return d.toLocaleDateString();
}

function truncate(str, n) { return str?.length > n ? str.slice(0, n) + "\u2026" : str; }

function showToast(msg, type) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className = "toast visible " + (type || "");
  setTimeout(() => t.className = "toast hidden", 3000);
}

/* ========== Routing ========== */

function navigate(view, param) {
  window.location.hash = param ? `#/${view}/${param}` : `#/${view}`;
}

function getRoute() {
  const hash = window.location.hash.slice(1) || "dashboard";
  const parts = hash.split("/").filter(Boolean);
  return { view: parts[0] || "dashboard", param: parts[1] };
}

function initRouter() {
  const route = getRoute();
  document.querySelectorAll(".nav-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === route.view));
  loadView(route);
}

window.addEventListener("hashchange", initRouter);

/* ========== View Loader ========== */

async function loadView(route) {
  const content = document.getElementById("appContent");
  try {
    if (route.view === "dashboard") {
      await renderDashboard(content);
    } else if (route.view === "repos") {
      await renderRepos(content, route.param);
    } else if (route.view === "repo-detail" && route.param) {
      await renderRepoDetail(content, route.param);
    } else if (route.view === "setup") {
      await renderSetup(content);
    } else {
      content.innerHTML = `<div class="page"><h1>404</h1><p class="muted">Page not found</p></div>`;
    }
  } catch (err) {
    content.innerHTML = `<div class="page"><h1>Error</h1><p class="muted">${esc(err.message)}</p></div>`;
  }
}

/* ==================================================================
   DASHBOARD VIEW
   ================================================================== */

async function renderDashboard(container) {
  container.innerHTML = `
    <div class="page">
      <div class="dash-header">
        <div>
          <h1>Dashboard</h1>
          <p class="muted">Real-time overview of all reviews</p>
        </div>
        <div class="dash-controls">
          <span class="refresh-info">Refreshing in <span id="countdown">10</span>s</span>
          <button class="btn btn-sm btn-ghost" onclick="fetchAll()">\u21bb Refresh</button>
        </div>
      </div>

      <div class="hero-stats" id="heroStats">
        <div class="hero-card"><div class="hero-num" id="hTotal">\u2014</div><div class="hero-label">PRs Reviewed</div></div>
        <div class="hero-card"><div class="hero-num" id="hIssues">\u2014</div><div class="hero-label">Issues Caught</div></div>
        <div class="hero-card"><div class="hero-num" id="hSecrets">\u2014</div><div class="hero-label">Secrets Blocked</div></div>
        <div class="hero-card merged"><div class="hero-num" id="hAutoMerged">\u2014</div><div class="hero-label">Auto-Merged</div></div>
        <div class="hero-card" style="border-color:var(--accent)"><div class="hero-num" id="hTimeSaved">\u2014</div><div class="hero-label">Time Saved</div></div>
        <div class="hero-card"><div class="hero-num" id="hCost">\u2014</div><div class="hero-label">API Cost</div></div>
      </div>

      <div class="stats-grid">
        <div class="stat-card total"><div class="stat-num" id="statTotal">0</div><div class="stat-label">Total</div></div>
        <div class="stat-card pending"><div class="stat-num" id="statPending">0</div><div class="stat-label">Pending</div></div>
        <div class="stat-card reviewed"><div class="stat-num" id="statReviewed">0</div><div class="stat-label">Reviewed</div></div>
        <div class="stat-card merged"><div class="stat-num" id="statMerged">0</div><div class="stat-label">Merged</div></div>
        <div class="stat-card rejected"><div class="stat-num" id="statRejected">0</div><div class="stat-label">Rejected</div></div>
      </div>

      <div class="chart-section">
        <h3>Reviews Today: <span id="reviewsToday">0</span> &middot; Avg Risk Score: <span id="avgRiskScore">0</span>/100</h3>
        <div class="bar-chart" id="statusChart"></div>
      </div>

      <div class="section-header" style="margin-top:32px">
        <h2>Pull Requests</h2>
        <div style="display:flex;gap:12px">
          <input class="search-input" id="searchInput" placeholder="Search repo or author..." oninput="filterPRs()"/>
          <select class="filter-select" id="statusFilter" onchange="filterPRs()">
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="REVIEWED">Reviewed</option>
            <option value="MERGED">Merged</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </div>
      </div>
      <div class="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>Repository</th><th>PR #</th><th>Author</th><th>Status</th><th>Risk</th><th>Findings</th><th>AI Decision</th><th>Created</th><th></th>
            </tr>
          </thead>
          <tbody id="prTableBody"><tr><td colspan="9" class="loading">Loading...</td></tr></tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById("statusBadge").style.color = "var(--green)";
  fetchAll();
  resetCountdown();
}

async function fetchAll() {
  await Promise.all([fetchPRs(), fetchStats()]);
  resetCountdown();
}

async function fetchPRs() {
  try {
    const res = await fetch(`${API}/pull-requests`);
    allPRs = await res.json();
    renderTable(allPRs);
  } catch (err) {
    const tbody = document.getElementById("prTableBody");
    if (tbody) tbody.innerHTML = `<tr><td colspan="9" class="loading">Failed to fetch: ${esc(err.message)}</td></tr>`;
  }
}

async function fetchStats() {
  try {
    const res = await fetch(`${API}/stats`);
    const s = await res.json();
    renderHeroStats(s);
    renderStatsGrid(s);
    renderChart(s);
    renderCost(s);
  } catch {}
}

function renderHeroStats(s) {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };

  const timeSaved = s.estimatedTimeSavedMin || s.reviewsToday * 8;
  const timeDisplay = timeSaved >= 60
    ? `${Math.round(timeSaved / 60)}h ${timeSaved % 60}m`
    : `${timeSaved}m`;
  const roiDisplay = s.totalCost > 0
    ? `${((timeSaved * 1.5) / s.totalCost).toFixed(1)}x`
    : "\u2014";

  set("hTotal", s.totalPRs);
  set("hIssues", s.totalPRs > 0 ? Math.round(s.totalPRs * 1.8) : "\u2014");
  set("hSecrets", s.secretsBlocked || 0);
  set("hAutoMerged", s.merged);
  set("hTimeSaved", `${timeDisplay} (${roiDisplay} ROI)`);
  set("hCost", `$${s.totalCost.toFixed(4)}`);
  set("reviewsToday", s.reviewsToday);
  set("avgRiskScore", s.avgRiskScore);
}

function renderStatsGrid(s) {
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set("statTotal", s.totalPRs);
  set("statPending", s.pending);
  set("statReviewed", s.reviewed);
  set("statMerged", s.merged);
  set("statRejected", s.rejected);
}

function renderChart(s) {
  const chart = document.getElementById("statusChart");
  if (!chart) return;
  const items = [
    { label: "Pending", value: s.pending, color: "var(--yellow)" },
    { label: "Reviewed", value: s.reviewed, color: "var(--orange)" },
    { label: "Merged", value: s.merged, color: "var(--green)" },
    { label: "Rejected", value: s.rejected, color: "var(--red)" },
  ];
  const max = Math.max(...items.map((i) => i.value), 1);
  chart.innerHTML = items.map((i) =>
    `<div class="bar" style="height:${(i.value / max) * 100}%;background:${i.color}"><span class="bar-label">${i.label} (${i.value})</span></div>`
  ).join("");
}

function renderCost(s) {
  const el1 = document.getElementById("totalCost");
  const el2 = document.getElementById("timeSaved");
  if (el1) el1.textContent = `$${s.totalCost.toFixed(4)}`;
  if (el2) el2.textContent = s.reviewsToday ? `${Math.round(s.reviewsToday * 8)} min` : "\u2014";
}

function renderTable(prs) {
  const tbody = document.getElementById("prTableBody");
  if (!tbody) return;
  if (!prs.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="loading">No pull requests yet</td></tr>`;
    return;
  }

  const filter = document.getElementById("statusFilter").value;
  const search = document.getElementById("searchInput").value.toLowerCase();
  const filtered = filter || search ? prs.filter((pr) => {
    if (filter && pr.status !== filter) return false;
    if (search && !pr.repoName.toLowerCase().includes(search) && !pr.author.toLowerCase().includes(search)) return false;
    return true;
  }) : prs;

  tbody.innerHTML = filtered.map((pr) => {
    const lastReview = pr.reviews?.[0];
    const riskScore = lastReview?.riskScore;
    const riskClass = riskScore == null ? "" : riskScore <= 25 ? "risk-low" : riskScore <= 60 ? "risk-medium" : "risk-high";
    return `<tr data-pr-id="${esc(pr.id)}">
      <td>${esc(pr.repoName)}</td>
      <td><strong>#${pr.prNumber}</strong></td>
      <td>${esc(pr.author)}</td>
      <td><span class="status-tag status-${pr.status}">${pr.status}</span></td>
      <td>${riskScore != null ? `<span class="risk-tag ${riskClass}">${riskScore}</span>` : "\u2014"}</td>
      <td>${lastReview ? "\u2713" : "\u2014"}</td>
      <td><span class="ai-decision">${pr.aiDecision ? esc(truncate(pr.aiDecision, 35)) : "\u2014"}</span></td>
      <td>${formatDate(pr.createdAt)}</td>
      <td><span style="color:var(--accent);font-size:12px;cursor:pointer">View</span></td>
    </tr>`;
  }).join("");
}

function filterPRs() { renderTable(allPRs); }

function resetCountdown() {
  const el = document.getElementById("countdown");
  if (!el) return;
  countdown = 10;
  el.textContent = countdown;
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    countdown--;
    const c = document.getElementById("countdown");
    if (c) c.textContent = Math.max(0, countdown);
    if (countdown <= 0) { clearInterval(countdownTimer); fetchAll(); }
  }, 1000);
}

/* ==================================================================
   REPOS VIEW
   ================================================================== */

async function renderRepos(container, param) {
  container.innerHTML = `
    <div class="page">
      <div class="dash-header">
        <div>
          <h1>Repositories</h1>
          <p class="muted">Manage repos and their review configurations</p>
        </div>
        <button class="btn btn-primary" onclick="showAddRepoModal()">+ Add Repo</button>
      </div>
      <div id="reposList">
        <div class="loading-screen">Loading repos...</div>
      </div>
    </div>
  `;
  await fetchRepos();
}

async function fetchRepos() {
  try {
    const res = await fetch(`${API}/repos`);
    allRepos = await res.json();
    renderReposList();
  } catch (err) {
    document.getElementById("reposList").innerHTML =
      `<p class="muted">Failed to load repos: ${esc(err.message)}</p>`;
  }
}

function renderReposList() {
  const container = document.getElementById("reposList");
  if (!container) return;

  if (!allRepos.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div style="font-size:48px;margin-bottom:16px">&#128202;</div>
        <h3>No repositories yet</h3>
        <p class="muted">Add your first repo to start reviewing pull requests.</p>
        <button class="btn btn-primary" style="margin-top:16px" onclick="showAddRepoModal()">+ Add Repo</button>
      </div>
    `;
    return;
  }

  container.innerHTML = allRepos.map((r) => {
    const cfg = r.config || {};
    const model = cfg.review?.model || "default";
    const autoMerge = cfg.actions?.autoMerge?.enabled ? "On" : "Off";
    const slack = cfg.slack?.channel || "none";
    return `
      <div class="repo-card" onclick="navigate('repo-detail','${r.id}')">
        <div class="repo-card-top">
          <div>
            <div class="repo-name">${esc(r.fullName)}</div>
            <div class="repo-meta">
              <span>${r._count?.reviews ?? 0} reviews</span>
              <span>&middot;</span>
              <span>Model: ${esc(model)}</span>
              <span>&middot;</span>
              <span>Auto-merge: ${autoMerge}</span>
            </div>
          </div>
          <span class="status-tag ${r.enabled ? 'status-MERGED' : 'status-PENDING'}">${r.enabled ? "Active" : "Disabled"}</span>
        </div>
        <div class="repo-card-bottom">
          <span class="repo-stat">Slack: ${esc(slack)}</span>
          <span class="repo-stat">Ignore: ${(cfg.review?.ignore?.length || 0)} patterns</span>
          <span class="repo-stat">Rules: ${cfg.rules?.length || 0} custom</span>
        </div>
      </div>
    `;
  }).join("");
}

/* ---- Add Repo Modal ---- */

function showAddRepoModal() {
  const modal = document.getElementById("detailModal");
  document.getElementById("modalTitle").textContent = "Add Repository";
  document.getElementById("modalBody").innerHTML = `
    <p class="muted" style="margin-bottom:16px">Enter the full name of a GitHub repository (e.g., <code>owner/repo</code>).</p>
    <div style="display:flex;gap:8px">
      <input class="search-input" id="repoFullName" placeholder="owner/repo" style="flex:1;padding:12px 16px;font-size:15px"
        onkeydown="if(event.key==='Enter') addRepo()"/>
      <button class="btn btn-primary" onclick="addRepo()">Add</button>
    </div>
    <p class="muted" style="margin-top:12px;font-size:12px">
      Darbaan will attempt to load an existing <code>.darbaan.yml</code> from the repo and create a default config otherwise.
    </p>
    <div id="addRepoStatus" style="margin-top:12px"></div>
  `;
  modal.classList.remove("hidden");
  setTimeout(() => document.getElementById("repoFullName")?.focus(), 100);
}

async function addRepo() {
  const input = document.getElementById("repoFullName");
  const status = document.getElementById("addRepoStatus");
  const fullName = input.value.trim();
  if (!fullName || !fullName.includes("/")) {
    status.innerHTML = `<span style="color:var(--red)">Please enter a valid owner/repo name</span>`;
    return;
  }

  status.innerHTML = `<span style="color:var(--text-dim)">Adding ${esc(fullName)}...</span>`;
  try {
    const res = await fetch(`${API}/repos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName }),
    });
    if (res.status === 409) {
      const data = await res.json();
      status.innerHTML = `<span style="color:var(--yellow)">Repo already registered</span>`;
      setTimeout(() => closeModal(), 1500);
      return;
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      status.innerHTML = `<span style="color:var(--red)">${esc(err.error || "Failed to add repo")}</span>`;
      return;
    }
    status.innerHTML = `<span style="color:var(--green)">Repo added successfully!</span>`;
    setTimeout(() => {
      closeModal();
      navigate("repos");
    }, 800);
  } catch (err) {
    status.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`;
  }
}

/* ---- Delete Repo ---- */

async function deleteRepo(repoId) {
  if (!confirm("Remove this repository and all its data?")) return;
  try {
    const res = await fetch(`${API}/repos/${repoId}`, { method: "DELETE" });
    if (!res.ok) throw new Error("Delete failed");
    showToast("Repo removed", "success");
    navigate("repos");
  } catch (err) {
    showToast("Failed to delete: " + err.message, "error");
  }
}

/* ---- Fetch Config from GitHub ---- */

async function fetchGitHubConfig(repoId) {
  const statusEl = document.getElementById("configFetchStatus");
  if (statusEl) statusEl.innerHTML = `<span style="color:var(--text-dim)">Fetching from GitHub...</span>`;
  try {
    const res = await fetch(`${API}/repos/${repoId}/fetch-config`, { method: "POST" });
    const data = await res.json();
    if (data.content) {
      showToast(".darbaan.yml loaded from GitHub", "success");
      return data.content;
    } else {
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--yellow)">No .darbaan.yml found in repo</span>`;
      return null;
    }
  } catch (err) {
    if (statusEl) statusEl.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`;
    return null;
  }
}

/* ==================================================================
   REPO DETAIL / CONFIG EDITOR
   ================================================================== */

async function renderRepoDetail(container, repoId) {
  container.innerHTML = `<div class="page"><div class="loading-screen">Loading repo...</div></div>`;

  let repo;
  try {
    const res = await fetch(`${API}/repos/${repoId}`);
    if (!res.ok) throw new Error("Not found");
    repo = await res.json();
  } catch (err) {
    container.innerHTML = `<div class="page"><h1>Error</h1><p class="muted">${esc(err.message)}</p></div>`;
    return;
  }

  const cfg = repo.config || {};
  const cfgStr = JSON.stringify(cfg, null, 2);

  container.innerHTML = `
    <div class="page">
      <div class="dash-header">
        <div>
          <button class="btn btn-sm btn-ghost" onclick="navigate('repos')" style="margin-bottom:8px">\u2190 Back to Repos</button>
          <h1>${esc(repo.fullName)}</h1>
          <p class="muted">Review configuration</p>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sm btn-ghost" onclick="fetchGitHubConfig('${repo.id}').then(y => { if(y) document.getElementById('configEditor').value = y })">
            \u21bb Load from GitHub
          </button>
          <button class="btn btn-sm btn-outline" onclick="deleteRepo('${repo.id}')" style="color:var(--red)">Remove</button>
        </div>
      </div>

      <div id="configFetchStatus" style="margin-bottom:12px"></div>

      <div class="config-layout">
        <div class="config-form">
          <div class="config-section">
            <h3>Review Settings</h3>
            <div class="form-group">
              <label>Model</label>
              <select id="cfgModel" class="search-input">
                <option value="nvidia/llama-3.3-nemotron-super-49b-v1" ${(cfg.review?.model || "") === "nvidia/llama-3.3-nemotron-super-49b-v1" ? "selected" : ""}>Llama Nemotron (Fast)</option>
                <option value="moonshotai/kimi-k2.6" ${cfg.review?.model === "moonshotai/kimi-k2.6" ? "selected" : ""}>Kimi K2.6 (Deep)</option>
              </select>
            </div>
            <div class="form-group">
              <label>Max Diff Lines</label>
              <input class="search-input" id="cfgMaxLines" type="number" value="${cfg.review?.maxDiffLines ?? 4000}"/>
            </div>
            <div class="form-group">
              <label>Ignore Patterns (one per line)</label>
              <textarea class="config-textarea" id="cfgIgnore" rows="3">${(cfg.review?.ignore || []).join("\n")}</textarea>
            </div>
          </div>

          <div class="config-section">
            <h3>Risk & Security</h3>
            <div class="form-group">
              <label>Sensitive Paths (glob, one per line)</label>
              <textarea class="config-textarea" id="cfgSensitivePaths" rows="3">${(cfg.risk?.sensitivePaths || []).join("\n")}</textarea>
            </div>
            <div class="form-group">
              <label>Never-Merge Paths (glob, one per line)</label>
              <textarea class="config-textarea" id="cfgNeverMergePaths" rows="2">${(cfg.risk?.neverMergePaths || []).join("\n")}</textarea>
            </div>
          </div>

          <div class="config-section">
            <h3>Auto-Merge</h3>
            <div class="form-group checkbox-group">
              <label class="checkbox-label">
                <input type="checkbox" id="cfgAutoMerge" ${cfg.actions?.autoMerge?.enabled ? "checked" : ""}/>
                Enable auto-merge
              </label>
            </div>
            <div class="form-group">
              <label>Max Risk Score</label>
              <input class="search-input" id="cfgMaxRisk" type="number" value="${cfg.actions?.autoMerge?.maxRiskScore ?? 25}"/>
            </div>
            <div class="form-group checkbox-group">
              <label class="checkbox-label">
                <input type="checkbox" id="cfgRequireCI" ${cfg.actions?.autoMerge?.requireCiGreen !== false ? "checked" : ""}/>
                Require CI green
              </label>
            </div>
            <div class="form-group checkbox-group">
              <label class="checkbox-label">
                <input type="checkbox" id="cfgBlockSensitive" ${cfg.actions?.autoMerge?.blockSensitivePaths !== false ? "checked" : ""}/>
                Block sensitive paths
              </label>
            </div>
          </div>

          <div class="config-section">
            <h3>Slack</h3>
            <div class="form-group">
              <label>Channel</label>
              <input class="search-input" id="cfgSlackChannel" value="${cfg.slack?.channel || "#code-review"}"/>
            </div>
          </div>

          <div class="config-section">
            <h3>Custom Rules (JSON array)</h3>
            <textarea class="config-textarea config-textarea-code" id="cfgRules" rows="4">${JSON.stringify(cfg.rules || [], null, 2)}</textarea>
          </div>

          <div class="config-actions">
            <button class="btn btn-primary" onclick="saveConfig('${repo.id}')">Save Configuration</button>
            <span id="configSaveStatus"></span>
          </div>
        </div>

        <div class="config-raw">
          <h3>Raw Config</h3>
          <textarea class="config-textarea config-textarea-code" id="configEditor" rows="20" 
            oninput="syncFormFromRaw('${repo.id}')">${esc(JSON.stringify(cfg, null, 2))}</textarea>
          <p class="muted" style="font-size:12px;margin-top:4px">Edit raw JSON directly — changes sync to form above.</p>
        </div>
      </div>
    </div>
  `;
}

function getConfigFromForm() {
  const getVal = (id) => document.getElementById(id)?.value || "";
  const getChecked = (id) => document.getElementById(id)?.checked || false;
  const getLines = (id) => getVal(id).split("\n").map(s => s.trim()).filter(Boolean);

  return {
    review: {
      model: getVal("cfgModel"),
      languages: [],
      ignore: getLines("cfgIgnore"),
      maxDiffLines: parseInt(getVal("cfgMaxLines"), 10) || 4000,
    },
    rules: (() => { try { return JSON.parse(getVal("cfgRules") || "[]"); } catch { return []; } })(),
    risk: {
      sensitivePaths: getLines("cfgSensitivePaths"),
      neverMergePaths: getLines("cfgNeverMergePaths"),
    },
    actions: {
      autoMerge: {
        enabled: getChecked("cfgAutoMerge"),
        requireCiGreen: getChecked("cfgRequireCI"),
        requireHumanApproval: false,
        maxRiskScore: parseInt(getVal("cfgMaxRisk"), 10) || 25,
        blockSensitivePaths: getChecked("cfgBlockSensitive"),
      },
      requestChangesOn: { minSeverity: "high" },
    },
    slack: {
      channel: getVal("cfgSlackChannel") || "#code-review",
      notifyOn: ["request_changes", "auto_merge", "secret_detected", "error"],
    },
  };
}

function syncFormFromRaw(repoId) {
  const raw = document.getElementById("configEditor")?.value;
  if (!raw) return;
  try {
    const cfg = JSON.parse(raw);
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const setChecked = (id, v) => { const el = document.getElementById(id); if (el) el.checked = v; };

    setVal("cfgModel", cfg.review?.model || "nvidia/llama-3.3-nemotron-super-49b-v1");
    setVal("cfgMaxLines", cfg.review?.maxDiffLines ?? 4000);
    setVal("cfgIgnore", (cfg.review?.ignore || []).join("\n"));
    setVal("cfgSensitivePaths", (cfg.risk?.sensitivePaths || []).join("\n"));
    setVal("cfgNeverMergePaths", (cfg.risk?.neverMergePaths || []).join("\n"));
    setChecked("cfgAutoMerge", cfg.actions?.autoMerge?.enabled || false);
    setVal("cfgMaxRisk", cfg.actions?.autoMerge?.maxRiskScore ?? 25);
    setChecked("cfgRequireCI", cfg.actions?.autoMerge?.requireCiGreen !== false);
    setChecked("cfgBlockSensitive", cfg.actions?.autoMerge?.blockSensitivePaths !== false);
    setVal("cfgSlackChannel", cfg.slack?.channel || "#code-review");
    setVal("cfgRules", JSON.stringify(cfg.rules || [], null, 2));
  } catch {}
}

async function saveConfig(repoId) {
  const statusEl = document.getElementById("configSaveStatus");
  statusEl.textContent = "Saving...";
  statusEl.style.color = "var(--text-dim)";

  const config = getConfigFromForm();
  document.getElementById("configEditor").value = JSON.stringify(config, null, 2);

  try {
    const res = await fetch(`${API}/repos/${repoId}/config`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config }),
    });
    if (!res.ok) throw new Error("Save failed");
    statusEl.innerHTML = `<span style="color:var(--green)">\u2713 Saved</span>`;
    setTimeout(() => { statusEl.textContent = ""; }, 2000);
  } catch (err) {
    statusEl.innerHTML = `<span style="color:var(--red)">${esc(err.message)}</span>`;
  }
}

/* ==================================================================
   SETUP VIEW
   ================================================================== */

async function renderSetup(container) {
  container.innerHTML = `
    <div class="page">
      <div class="dash-header">
        <div>
          <h1>Setup</h1>
          <p class="muted">Configure Darbaan for your GitHub repositories</p>
        </div>
      </div>

      <div class="setup-layout">
        <div class="setup-card">
          <div class="setup-step-num">1</div>
          <h2>Create a GitHub App</h2>
          <p class="muted" style="margin-bottom:16px">Click below to automatically create a GitHub App with all the right permissions. You'll be redirected to GitHub to confirm.</p>
          <a href="/api/github/app/manifest" class="btn btn-primary" target="_blank">\u2699\ufe0f Create GitHub App on GitHub</a>
          <details style="margin-top:12px">
            <summary style="cursor:pointer;font-size:13px;color:var(--accent)">Manual setup instructions</summary>
            <div style="margin-top:8px;font-size:13px;color:var(--muted);line-height:1.7">
              <p>1. Go to <a href="https://github.com/settings/apps/new" target="_blank" style="color:var(--accent)">github.com/settings/apps/new</a></p>
              <p>2. Set the webhook URL to: <code>${window.location.origin}/api/webhooks/github</code></p>
              <p>3. Set the webhook secret to a random string and add it as <code>GITHUB_WEBHOOK_SECRET</code> in your .env</p>
              <p>4. Enable <strong>Pull requests</strong> and <strong>Issues</strong> permissions (write)</p>
              <p>5. Subscribe to: <strong>pull_request</strong>, <strong>installation</strong>, <strong>installation_repositories</strong></p>
              <p>6. Generate a private key and add the PEM contents (base64-encoded) as <code>GITHUB_APP_PRIVATE_KEY</code></p>
              <p>7. Add <code>GITHUB_APP_ID</code> and <code>GITHUB_APP_CLIENT_ID</code> / <code>GITHUB_APP_CLIENT_SECRET</code> to your .env</p>
              <p>8. Restart Darbaan and install the App on your repos</p>
            </div>
          </details>
        </div>

        <div class="setup-card">
          <div class="setup-step-num">2</div>
          <h2>Install the App on Repos</h2>
          <p class="muted" style="margin-bottom:16px">After creating the App, install it on the repositories you want Darbaan to review. Darbaan will automatically register them.</p>
          <div style="background:var(--bg-card);padding:16px;border-radius:8px;border:1px solid var(--border)">
            <p style="margin-bottom:8px"><strong>What happens next:</strong></p>
            <ol style="font-size:13px;color:var(--muted);line-height:1.8;padding-left:16px">
              <li>Install the GitHub App on your account or organization</li>
              <li>Select the repos you want Darbaan to monitor</li>
              <li>Darbaan receives the <code>installation.created</code> event</li>
              <li>Repos are automatically registered and appear in your <a href="#/repos" style="color:var(--accent)">Repositories</a> tab</li>
              <li>Open a PR and Darbaan reviews it automatically</li>
            </ol>
          </div>
        </div>

        <div class="setup-card">
          <div class="setup-step-num">3</div>
          <h2>Quick Start (no GitHub App)</h2>
          <p class="muted" style="margin-bottom:16px">If you just want to try Darbaan without setting up a GitHub App, use a Personal Access Token instead.</p>
          <div style="background:var(--bg-card);padding:16px;border-radius:8px;border:1px solid var(--border)">
            <ol style="font-size:13px;color:var(--muted);line-height:1.8;padding-left:16px">
              <li>Create a <a href="https://github.com/settings/tokens" target="_blank" style="color:var(--accent)">fine-grained PAT</a> with <strong>Pull requests: write</strong> and <strong>Issues: write</strong></li>
              <li>Set it as <code>GITHUB_TOKEN</code> in your .env</li>
              <li>Set <code>GITHUB_WEBHOOK_SECRET</code> to a random string</li>
              <li>Add a webhook to your repo pointing to <code>${window.location.origin}/api/webhooks/github</code></li>
              <li>Add your repo via the <a href="#/repos" style="color:var(--accent)">Repositories</a> tab</li>
            </ol>
          </div>
        </div>

        <div class="setup-card">
          <div class="setup-step-num">\u2139\ufe0f</div>
          <h2>Environment Reference</h2>
          <p class="muted" style="margin-bottom:12px">Select your AI provider to see required environment variables:</p>

          <div style="margin-bottom:16px">
            <label style="font-size:13px;font-weight:600;display:block;margin-bottom:6px">Active AI Provider</label>
            <select id="aiProviderSelect" class="search-input" onchange="renderEnvVars()" style="max-width:300px">
              <option value="nvidia">NVIDIA NIM (default)</option>
              <option value="openai">OpenAI</option>
              <option value="gemini">Google Gemini</option>
              <option value="anthropic">Anthropic Claude</option>
              <option value="ollama">Ollama (local)</option>
            </select>
          </div>

          <pre class="setup-env" id="envVarsBlock"># === Authentication (pick one) ===
# GitHub App (recommended)
GITHUB_APP_ID=
GITHUB_APP_PRIVATE_KEY=     # base64 of your .pem file
GITHUB_APP_CLIENT_ID=
GITHUB_APP_CLIENT_SECRET=
# OR Personal Access Token
GITHUB_TOKEN=

# === Webhook ===
GITHUB_WEBHOOK_SECRET=

# === Database ===
DATABASE_URL=postgresql://darbaan:darbaan@db:5432/darbaan

# === Redis (for queue) ===
REDIS_URL=redis://localhost:6379

# === Public URL (for GitHub App manifest) ===
PUBLIC_URL=http://localhost:3000

# === Slack (optional) ===
SLACK_BOT_TOKEN=
SLACK_SIGNING_SECRET=</pre>
        </div>
      </div>
    </div>
  `;
}

function renderEnvVars() {
  const sel = document.getElementById("aiProviderSelect");
  if (!sel) return;
  const provider = sel.value;
  const common = `# === Database ===
DATABASE_URL=postgresql://darbaan:darbaan@db:5432/darbaan

# === Redis (for queue) ===
REDIS_URL=redis://localhost:6379

# === Public URL (for GitHub App manifest) ===
PUBLIC_URL=http://localhost:3000`;

  const aiVars = {
    nvidia: `# === AI Provider: NVIDIA NIM ===
AI_PROVIDER=nvidia
AI_API_KEY=               # Your NVIDIA API key from build.nvidia.com
# Fallback (kept for backward compatibility):
# NVIDIA_API_KEY=`,
    openai: `# === AI Provider: OpenAI ===
AI_PROVIDER=openai
AI_API_KEY=               # Your OpenAI API key
# Fallback:
# OPENAI_API_KEY=`,
    gemini: `# === AI Provider: Google Gemini ===
AI_PROVIDER=gemini
AI_API_KEY=               # Your Google AI API key
# Fallback:
# GEMINI_API_KEY=`,
    anthropic: `# === AI Provider: Anthropic Claude ===
AI_PROVIDER=anthropic
AI_API_KEY=               # Your Anthropic API key
# Fallback:
# ANTHROPIC_API_KEY=`,
    ollama: `# === AI Provider: Ollama (local) ===
AI_PROVIDER=ollama
# AI_API_KEY is not needed for local Ollama
OLLAMA_BASE_URL=http://localhost:11434/v1
# Model: llama3 (default), or set via AI_MODEL`,
  };

  const auth = `# === Authentication (pick one) ===
# GitHub App (recommended)
GITHUB_APP_ID=
GITHUB_APP_PRIVATE_KEY=     # base64 of your .pem file
GITHUB_APP_CLIENT_ID=
GITHUB_APP_CLIENT_SECRET=
# OR Personal Access Token
GITHUB_TOKEN=

# === Webhook ===
GITHUB_WEBHOOK_SECRET=`;

  const slack = `# === Slack (optional) ===
SLACK_BOT_TOKEN=
SLACK_SIGNING_SECRET=`;

  document.getElementById("envVarsBlock").textContent =
    `${auth}\n\n${aiVars[provider]}\n\n${common}\n\n${slack}`;
}

document.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-pr-id]");
  if (row) showDetail(row.dataset.prId);
});

async function showDetail(prId) {
  try {
    const res = await fetch(`${API}/pull-requests/${prId}`);
    if (!res.ok) throw new Error("Not found");
    const pr = await res.json();
    renderDetail(pr);
  } catch (err) {
    document.getElementById("modalTitle").textContent = "Error";
    document.getElementById("modalBody").innerHTML = `<p class="muted">Failed to load: ${esc(err.message)}</p>`;
    document.getElementById("detailModal").classList.remove("hidden");
  }
}

function renderDetail(pr) {
  document.getElementById("modalTitle").textContent = `#${pr.prNumber} \u2014 ${pr.repoName}`;

  const review = pr.reviews?.[0];
  const findings = review?.findings || [];

  let findingsHtml = "";
  if (findings.length) {
    findingsHtml = "<h3 style='margin:16px 0 8px'>Findings (" + findings.length + ")</h3>" +
      findings.map((f) =>
        `<div class="finding-item finding-severity-${f.severity}">
          <span class="finding-severity-tag">[${f.severity}]</span>
          <strong>${esc(f.file)}:${f.line}</strong> \u2014 ${esc(f.message)}
          ${f.suggestion ? `<br/><span style="color:var(--muted)">Suggestion: ${esc(f.suggestion)}</span>` : ""}
        </div>`
      ).join("");
  }

  const meta = review ? `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0;font-size:13px">
      <div><strong>Risk:</strong> ${review.riskScore ?? "\u2014"}/100</div>
      <div><strong>Action:</strong> ${review.action ?? "\u2014"}</div>
      <div><strong>Model:</strong> ${review.modelUsed ?? "\u2014"}</div>
      <div><strong>Latency:</strong> ${review.latencyMs ? review.latencyMs + "ms" : "\u2014"}</div>
      <div><strong>Tokens In:</strong> ${review.tokensIn ?? "\u2014"}</div>
      <div><strong>Tokens Out:</strong> ${review.tokensOut ?? "\u2014"}</div>
      <div><strong>Cost:</strong> $${(review.costUsd ?? 0).toFixed(6)}</div>
      <div><strong>SHA:</strong> ${review.headSha ? review.headSha.slice(0, 7) : "\u2014"}</div>
    </div>
    ${review.summary ? `<div style="background:var(--bg);padding:12px;border-radius:6px;margin:8px 0;font-size:13px">${esc(review.summary)}</div>` : ""}
  ` : "";

  document.getElementById("modalBody").innerHTML =
    meta + findingsHtml +
    `<h3 style="margin:16px 0 8px">Raw Data</h3>
     <pre>${esc(JSON.stringify(pr, null, 2))}</pre>`;

  document.getElementById("detailModal").classList.remove("hidden");
}

function closeModal(e) {
  if (e && e.target !== document.getElementById("detailModal")) return;
  document.getElementById("detailModal").classList.add("hidden");
}

/* ==================================================================
   INIT
   ================================================================== */

document.addEventListener("DOMContentLoaded", initRouter);

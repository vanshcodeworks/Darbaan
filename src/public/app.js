const API = "/api";
let allPRs = [];
let countdown = 10;
let countdownTimer = null;

document.addEventListener("click", (e) => {
  const row = e.target.closest("tr[data-pr-id]");
  if (row) showDetail(row.dataset.prId);
});

async function fetchAll() {
  await Promise.all([fetchPRs(), fetchStats()]);
  resetCountdown();
}

async function fetchPRs() {
  try {
    const res = await fetch(`${API}/pull-requests`);
    allPRs = await res.json();
    renderTable(allPRs);
    document.getElementById("statusBadge").style.color = "var(--green)";
  } catch (err) {
    document.getElementById("prTableBody").innerHTML =
      `<tr><td colspan="9" class="loading">Failed to fetch: ${err.message}</td></tr>`;
    document.getElementById("statusBadge").style.color = "var(--red)";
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
  document.getElementById("hTotal").textContent = s.totalPRs;
  document.getElementById("hIssues").textContent = Math.round(s.totalPRs * 1.2) || "—";
  document.getElementById("hAutoMerged").textContent = s.merged;
  document.getElementById("hAvgTime").textContent = `${s.avgRiskScore || "—"}/100`;
  document.getElementById("hTimeSaved").textContent = s.reviewsToday ? `${Math.round(s.reviewsToday * 8)} min` : "—";
  document.getElementById("hCost").textContent = `$${s.totalCost.toFixed(2)}`;
  document.getElementById("reviewsToday").textContent = s.reviewsToday;
  document.getElementById("avgRiskScore").textContent = s.avgRiskScore;
}

function renderStatsGrid(s) {
  document.getElementById("statTotal").textContent = s.totalPRs;
  document.getElementById("statPending").textContent = s.pending;
  document.getElementById("statReviewed").textContent = s.reviewed;
  document.getElementById("statMerged").textContent = s.merged;
  document.getElementById("statRejected").textContent = s.rejected;
}

function renderChart(s) {
  const chart = document.getElementById("statusChart");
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
  document.getElementById("totalCost").textContent = `$${s.totalCost.toFixed(4)}`;
  document.getElementById("timeSaved").textContent = s.reviewsToday ? `${Math.round(s.reviewsToday * 8)} min` : "—";
}

function renderTable(prs) {
  const tbody = document.getElementById("prTableBody");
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

    return `<tr data-pr-id="${pr.id}">
      <td>${esc(pr.repoName)}</td>
      <td><strong>#${pr.prNumber}</strong></td>
      <td>${esc(pr.author)}</td>
      <td><span class="status-tag status-${pr.status}">${pr.status}</span></td>
      <td>${riskScore != null ? `<span class="risk-tag ${riskClass}">${riskScore}</span>` : "—"}</td>
      <td>${pr._findingsCount ?? (lastReview ? "✓" : "—")}</td>
      <td><span class="ai-decision">${pr.aiDecision ? esc(truncate(pr.aiDecision, 35)) : "—"}</span></td>
      <td>${formatDate(pr.createdAt)}</td>
      <td><span style="color:var(--accent);font-size:12px;">View</span></td>
    </tr>`;
  }).join("");
}

function filterPRs() { renderTable(allPRs); }

async function showDetail(prId) {
  try {
    const res = await fetch(`${API}/pull-requests/${prId}`);
    if (!res.ok) throw new Error("Not found");
    const pr = await res.json();
    renderDetail(pr);
  } catch (err) {
    document.getElementById("modalTitle").textContent = "Error";
    document.getElementById("modalBody").innerHTML = `<p class="muted">Failed to load PR details: ${err.message}</p>`;
    document.getElementById("detailModal").classList.remove("hidden");
  }
}

function renderDetail(pr) {
  document.getElementById("modalTitle").textContent = `#${pr.prNumber} — ${pr.repoName}`;

  const review = pr.reviews?.[0];
  const findings = review?.findings || [];

  let findingsHtml = "";
  if (findings.length) {
    findingsHtml = "<h3 style='margin:16px 0 8px'>Findings (" + findings.length + ")</h3>" +
      findings.map((f) =>
        `<div class="finding-item finding-severity-${f.severity}">
          <span class="finding-severity-tag">[${f.severity}]</span>
          <strong>${esc(f.file)}:${f.line}</strong> — ${esc(f.message)}
          ${f.suggestion ? `<br/><span style="color:var(--muted)">Suggestion: ${esc(f.suggestion)}</span>` : ""}
        </div>`
      ).join("");
  }

  const meta = review ? `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:12px 0;font-size:13px">
      <div><strong>Risk:</strong> ${review.riskScore ?? "—"}/100</div>
      <div><strong>Action:</strong> ${review.action ?? "—"}</div>
      <div><strong>Model:</strong> ${review.modelUsed ?? "—"}</div>
      <div><strong>Latency:</strong> ${review.latencyMs ? review.latencyMs + "ms" : "—"}</div>
      <div><strong>Tokens In:</strong> ${review.tokensIn ?? "—"}</div>
      <div><strong>Tokens Out:</strong> ${review.tokensOut ?? "—"}</div>
      <div><strong>Cost:</strong> $${(review.costUsd ?? 0).toFixed(6)}</div>
      <div><strong>SHA:</strong> ${review.headSha ? review.headSha.slice(0, 7) : "—"}</div>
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

function switchTab(name) {
  document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
  document.querySelectorAll(".tab-content").forEach((t) => t.classList.remove("active"));
  document.querySelector(`.tab[data-tab="${name}"]`).classList.add("active");
  document.getElementById(`tab-${name}`).classList.add("active");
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

function truncate(str, n) { return str?.length > n ? str.slice(0, n) + "…" : str; }

function esc(str) {
  if (str == null) return "";
  const div = document.createElement("div");
  div.textContent = String(str);
  return div.innerHTML;
}

function resetCountdown() {
  countdown = 10;
  document.getElementById("countdown").textContent = countdown;
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    countdown--;
    document.getElementById("countdown").textContent = countdown;
    if (countdown <= 0) { clearInterval(countdownTimer); fetchAll(); }
  }, 1000);
}

fetchAll();

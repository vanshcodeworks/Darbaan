const API_BASE = "/api";
let countdown = 5;
let countdownTimer = null;

async function fetchPRs() {
  try {
    const res = await fetch(`${API_BASE}/pull-requests`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const prs = await res.json();
    renderTable(prs);
    renderStats(prs);
    document.getElementById("statusBadge").style.color = "var(--green)";
  } catch (err) {
    document.getElementById("prTableBody").innerHTML =
      `<tr><td colspan="7" class="loading">Failed to fetch: ${err.message}</td></tr>`;
    document.getElementById("statusBadge").style.color = "var(--red)";
  }
  resetCountdown();
}

function renderStats(prs) {
  document.getElementById("statTotal").textContent = prs.length;
  document.getElementById("statPending").textContent = prs.filter(p => p.status === "PENDING").length;
  document.getElementById("statReviewed").textContent = prs.filter(p => p.status === "REVIEWED").length;
  document.getElementById("statMerged").textContent = prs.filter(p => p.status === "MERGED").length;
  document.getElementById("statRejected").textContent = prs.filter(p => p.status === "REJECTED").length;
}

function renderTable(prs) {
  if (prs.length === 0) {
    document.getElementById("prTableBody").innerHTML =
      `<tr><td colspan="7" class="loading">No pull requests yet</td></tr>`;
    return;
  }

  document.getElementById("prTableBody").innerHTML = prs.map(pr => `
    <tr onclick="showDetail(${escapeHtml(JSON.stringify(pr))})">
      <td>${escapeHtml(pr.repoName)}</td>
      <td><strong>#${pr.prNumber}</strong></td>
      <td>${escapeHtml(pr.author)}</td>
      <td><span class="status-tag status-${pr.status}">${pr.status}</span></td>
      <td><span class="ai-decision" title="${escapeHtml(pr.aiDecision || "")}">${pr.aiDecision ? escapeHtml(truncate(pr.aiDecision, 40)) : "—"}</span></td>
      <td>${formatDate(pr.createdAt)}</td>
      <td><span class="view-link">View</span></td>
    </tr>
  `).join("");
}

function showDetail(pr) {
  document.getElementById("modalTitle").textContent = `#${pr.prNumber} — ${pr.repoName}`;
  document.getElementById("modalBody").textContent = JSON.stringify(pr, null, 2);
  document.getElementById("detailModal").classList.remove("hidden");
}

function closeModal(e) {
  if (e && e.target !== document.getElementById("detailModal")) return;
  document.getElementById("detailModal").classList.add("hidden");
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

function truncate(str, n) {
  return str.length > n ? str.slice(0, n) + "..." : str;
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function resetCountdown() {
  countdown = 5;
  document.getElementById("countdown").textContent = countdown;
  if (countdownTimer) clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    countdown--;
    document.getElementById("countdown").textContent = countdown;
    if (countdown <= 0) {
      clearInterval(countdownTimer);
      fetchPRs();
    }
  }, 1000);
}

fetchPRs();

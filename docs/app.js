const API_BASE = "https://rkmaurya-skillsyncer.hf.space";
const MAX_BYTES = 10 * 1024 * 1024;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * 58; // 364.42

const el = (id) => document.getElementById(id);

let jdMode = "text";
let historyRows = [];
let selectedVerdictChip = "All";
let lastResult = null;

function showToast(msg) {
  const toast = el("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.add("hidden"), 2500);
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Navigation tabs
function setActiveTab(tab) {
  const isStudent = tab === "student";
  el("tabStudent").classList.toggle("active", isStudent);
  el("tabRecruiter").classList.toggle("active", !isStudent);
  el("tabStudent").setAttribute("aria-selected", String(isStudent));
  el("tabRecruiter").setAttribute("aria-selected", String(!isStudent));
  el("panelStudent").classList.toggle("hidden", !isStudent);
  el("panelRecruiter").classList.toggle("hidden", isStudent);
}

el("tabStudent").addEventListener("click", () => setActiveTab("student"));
el("tabRecruiter").addEventListener("click", () => setActiveTab("recruiter"));

// JD mode toggle
el("jdModeTextBtn").addEventListener("click", () => {
  jdMode = "text";
  el("jdModeTextBtn").classList.add("active");
  el("jdModeFileBtn").classList.remove("active");
  el("jdTextWrap").classList.remove("hidden");
  el("jdFileWrap").classList.add("hidden");
});

el("jdModeFileBtn").addEventListener("click", () => {
  jdMode = "file";
  el("jdModeFileBtn").classList.add("active");
  el("jdModeTextBtn").classList.remove("active");
  el("jdFileWrap").classList.remove("hidden");
  el("jdTextWrap").classList.add("hidden");
});

// Word counter & clear
function updateWordCount() {
  const text = el("jdTextInput").value.trim();
  const count = text ? text.split(/\s+/).length : 0;
  el("jdWordCount").textContent = `${count} word${count === 1 ? "" : "s"}`;
}

el("jdTextInput").addEventListener("input", updateWordCount);
el("clearJdTextBtn").addEventListener("click", () => {
  el("jdTextInput").value = "";
  updateWordCount();
});

// File dropzones
function wireDropzone(cfg) {
  const dz = el(cfg.dropzone);
  const input = el(cfg.input);
  const empty = el(cfg.empty);
  const selected = el(cfg.selected);
  const nameEl = el(cfg.name);
  const sizeEl = el(cfg.size);

  const sync = () => {
    if (input.files.length) {
      const f = input.files[0];
      nameEl.textContent = f.name;
      sizeEl.textContent = formatBytes(f.size);
      empty.classList.add("hidden");
      selected.classList.remove("hidden");
    } else {
      empty.classList.remove("hidden");
      selected.classList.add("hidden");
    }
  };

  input.addEventListener("change", sync);
  el(cfg.clearBtn).addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    input.value = "";
    sync();
  });

  dz.addEventListener("dragover", (e) => {
    e.preventDefault();
    dz.classList.add("dragover");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    if (e.dataTransfer.files.length) {
      input.files = e.dataTransfer.files;
      sync();
    }
  });

  return sync;
}

const syncResumeZone = wireDropzone({
  dropzone: "resumeDropzone",
  input: "resumeInput",
  empty: "resumeEmptyState",
  selected: "resumeSelectedState",
  name: "resumeFileName",
  size: "resumeFileSize",
  clearBtn: "clearResumeBtn",
});

const syncJdZone = wireDropzone({
  dropzone: "jdDropzone",
  input: "jdFileInput",
  empty: "jdEmptyState",
  selected: "jdSelectedState",
  name: "jdFileName",
  size: "jdFileSize",
  clearBtn: "clearJdFileBtn",
});

// One-click sample demo
el("trySampleBtn").addEventListener("click", () => {
  const sampleResume = [
    "Raushan Kumar",
    "Summary:",
    "Backend Python Developer with 2 years of experience building REST APIs with FastAPI, SQL, and Docker.",
    "Skills:",
    "Python, FastAPI, PostgreSQL, Docker, Git, REST APIs, Linux",
    "Experience:",
    "- Built scalable FastAPI microservices and PostgreSQL schemas.",
    "- Containerized backend services with Docker.",
  ].join("\n");

  const dt = new DataTransfer();
  dt.items.add(new File([sampleResume], "sample_resume.txt", { type: "text/plain" }));
  el("resumeInput").files = dt.files;
  syncResumeZone();

  el("jdModeTextBtn").click();
  el("jdTextInput").value = [
    "Backend Python Developer",
    "Requirements:",
    "- Python",
    "- FastAPI",
    "- SQL / PostgreSQL",
    "- Docker",
    "- Unit testing with pytest",
  ].join("\n");
  updateWordCount();
  showToast("Sample resume & JD loaded! Click Analyze Match Score.");
});

// Backend health ping
async function checkBackendHealth() {
  const pill = el("apiStatus");
  const text = el("apiStatusText");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      pill.className = "status-badge status-online";
      text.textContent = "Backend Online";
      return true;
    }
  } catch {
    // Sleeping or unreachable
  }
  pill.className = "status-badge status-offline";
  text.textContent = "Waking / Offline";
  return false;
}

checkBackendHealth();

async function fetchWithWakeup(url, options = {}, timeoutMs = 60000) {
  const withTimeout = async (targetUrl, opts) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(targetUrl, { ...opts, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const res = await withTimeout(url, options);
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      await withTimeout(`${API_BASE}/health`, {}).catch(() => {});
      return await withTimeout(url, options);
    }
    return res;
  } catch (err) {
    if (err.name === "AbortError") {
      throw new Error("Request timed out. Please try again.");
    }
    await withTimeout(`${API_BASE}/health`, {}).catch(() => {});
    return await withTimeout(url, options);
  }
}

function showError(boxId, msg) {
  const box = el(boxId);
  if (!msg) {
    box.classList.add("hidden");
    box.textContent = "";
    return;
  }
  box.textContent = `❌ ${msg}`;
  box.classList.remove("hidden");
}

// Suggestion tabs
document.querySelectorAll(".sug-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".sug-tab").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.sug;
    el("sugPanelFixes").classList.toggle("hidden", target !== "fixes");
    el("sugPanelSkills").classList.toggle("hidden", target !== "skills");
    el("sugPanelExp").classList.toggle("hidden", target !== "exp");
  });
});

function renderSuggestions(listEl, items, emptyMsg) {
  listEl.innerHTML = "";
  const values = Array.isArray(items) && items.length ? items : [emptyMsg];
  values.forEach((text) => {
    const li = document.createElement("li");
    const span = document.createElement("span");
    span.textContent = text;
    li.appendChild(span);

    if (items && items.length) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.className = "btn-outline-sm";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(text);
        showToast("Copied suggestion!");
      });
      li.appendChild(copyBtn);
    }
    listEl.appendChild(li);
  });
}

function animateGauge(score, verdict) {
  const clamped = Math.min(100, Math.max(0, Number(score) || 0));
  const arc = el("gaugeArc");
  const offset = GAUGE_CIRCUMFERENCE * (1 - clamped / 100);
  arc.style.strokeDashoffset = String(offset);
  arc.style.stroke =
    verdict === "High" ? "#059669" : verdict === "Medium" ? "#d97706" : "#e11d48";
  el("scoreText").textContent = `${clamped}%`;
}

// Evaluate Resume
el("evaluateBtn").addEventListener("click", async () => {
  showError("studentError", "");
  const resumeFile = el("resumeInput").files[0];
  if (!resumeFile) {
    showError("studentError", "Please upload your resume (PDF, DOCX, or TXT).");
    return;
  }
  if (resumeFile.size > MAX_BYTES) {
    showError("studentError", "Resume exceeds the 10 MB upload limit.");
    return;
  }

  const form = new FormData();
  form.append("resume_file", resumeFile);

  if (jdMode === "file") {
    const jdFile = el("jdFileInput").files[0];
    if (!jdFile) {
      showError("studentError", "Please upload a Job Description file.");
      return;
    }
    if (jdFile.size > MAX_BYTES) {
      showError("studentError", "Job Description file exceeds the 10 MB upload limit.");
      return;
    }
    form.append("jd_file", jdFile);
  } else {
    const jdText = el("jdTextInput").value.trim();
    if (!jdText) {
      showError("studentError", "Please paste a Job Description.");
      return;
    }
    form.append("jd_file", new Blob([jdText], { type: "text/plain" }), "jd.txt");
  }

  const btn = el("evaluateBtn");
  btn.disabled = true;
  el("evaluateBtnText").textContent = "⏳ Analyzing Resume...";
  el("evaluateHint").textContent = "Running semantic match & generating AI feedback...";

  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/`, { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError("studentError", data.detail || `Request failed (${res.status}).`);
      return;
    }

    lastResult = data;
    el("resultTitle").textContent = data.jd_title || "Evaluation Result";
    el("resultMeta").textContent = `Resume: ${data.resume_filename || resumeFile.name}`;

    const badge = el("verdictBadge");
    badge.textContent = `${data.verdict} Fit`;
    badge.className = `verdict-pill verdict-${data.verdict}`;

    el("resultSection").classList.remove("hidden");
    requestAnimationFrame(() => animateGauge(data.score, data.verdict));

    const semPct = Math.round((data.semantic_similarity || 0) * 100);
    const mustPct = Math.round((data.must_have_score || 0) * 100);
    const nicePct = Math.round((data.nice_to_have_score || 0) * 100);

    el("mSemantic").textContent = `${semPct}%`;
    el("barSemantic").style.width = `${semPct}%`;
    el("mMustHave").textContent = `${mustPct}%`;
    el("barMustHave").style.width = `${mustPct}%`;
    el("mNiceHave").textContent = `${nicePct}%`;
    el("barNiceHave").style.width = `${nicePct}%`;
    el("mDegree").textContent = data.degree_match ? "Matched" : "Not Matched";
    el("barDegree").style.width = data.degree_match ? "100%" : "0%";

    const missing = data.missing_must_have || [];
    const missingBox = el("missingSkills");
    missingBox.innerHTML = "";
    if (missing.length) {
      missing.forEach((s) => {
        const chip = document.createElement("span");
        chip.className = "skill-chip";
        chip.textContent = s;
        missingBox.appendChild(chip);
      });
      el("missingWrap").classList.remove("hidden");
    } else {
      el("missingWrap").classList.add("hidden");
    }

    const sug = data.suggestions || {};
    renderSuggestions(el("sugFixes"), sug.resume_fixes, "No resume fixes returned.");
    renderSuggestions(el("sugSkills"), sug.skills_to_add, "No missing skills suggested.");
    renderSuggestions(el("sugExp"), sug.experience_suggestions, "No experience suggestions returned.");

    const fallback = el("fallbackNotice");
    if (sug.error) {
      fallback.textContent = `ℹ️ ${sug.error}`;
      fallback.classList.remove("hidden");
    } else {
      fallback.classList.add("hidden");
    }

    el("resultSection").scrollIntoView({ behavior: "smooth", block: "start" });
    checkBackendHealth();
  } catch (err) {
    showError("studentError", err.message || "Network error occurred.");
  } finally {
    btn.disabled = false;
    el("evaluateBtnText").textContent = "🚀 Analyze Match Score";
    el("evaluateHint").textContent = "";
  }
});

el("copyReportBtn").addEventListener("click", () => {
  if (!lastResult) return;
  const sug = lastResult.suggestions || {};
  const lines = [
    `SkillSyncer Report — ${lastResult.jd_title}`,
    `Resume: ${lastResult.resume_filename}`,
    `Score: ${lastResult.score}% (${lastResult.verdict} Fit)`,
    "",
    "Resume Fixes:",
    ...(sug.resume_fixes || []).map((x) => `- ${x}`),
  ];
  navigator.clipboard?.writeText(lines.join("\n"));
  showToast("Full report copied!");
});

// Recruiter Dashboard
const savedKey = sessionStorage.getItem("skillsyncer_api_key");
if (savedKey) el("apiKeyInput").value = savedKey;

function getApiHeaders() {
  const key = el("apiKeyInput").value.trim();
  if (key) {
    sessionStorage.setItem("skillsyncer_api_key", key);
    return { "X-API-Key": key };
  }
  return {};
}

function updateKpis(rows) {
  el("kpiTotal").textContent = String(rows.length);
  if (!rows.length) {
    el("kpiAvg").textContent = "0%";
    el("kpiHigh").textContent = "0";
    el("kpiRole").textContent = "—";
    return;
  }
  const avg = rows.reduce((acc, r) => acc + Number(r.score || 0), 0) / rows.length;
  const highCount = rows.filter((r) => r.verdict === "High").length;
  const roleCounts = {};
  rows.forEach((r) => {
    if (r.jd_title) roleCounts[r.jd_title] = (roleCounts[r.jd_title] || 0) + 1;
  });
  const topRole = Object.entries(roleCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "—";

  el("kpiAvg").textContent = `${avg.toFixed(1)}%`;
  el("kpiHigh").textContent = String(highCount);
  el("kpiRole").textContent = topRole;
}

function renderHistoryTable() {
  const search = el("filterSearch").value.trim().toLowerCase();
  const jdTitle = el("filterJdTitle").value;
  const minScore = Number(el("filterMinScore").value);

  const filtered = historyRows.filter((row) => {
    if (search && !(row.resume_filename || "").toLowerCase().includes(search)) return false;
    if (selectedVerdictChip !== "All" && row.verdict !== selectedVerdictChip) return false;
    if (jdTitle !== "All" && row.jd_title !== jdTitle) return false;
    if (Number(row.score || 0) < minScore) return false;
    return true;
  });

  updateKpis(filtered);

  const tbody = el("historyBody");
  tbody.innerHTML = "";

  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "empty-cell";
    td.textContent = "No matching evaluations found.";
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  filtered.forEach((row) => {
    const tr = document.createElement("tr");
    tr.addEventListener("click", () => loadEvaluationDetail(row.id));

    [row.id, row.jd_title, row.resume_filename, `${row.score}%`, row.verdict, row.timestamp].forEach((val, idx) => {
      const td = document.createElement("td");
      if (idx === 4) {
        const span = document.createElement("span");
        span.className = `verdict-pill verdict-${val}`;
        span.textContent = val;
        td.appendChild(span);
      } else {
        td.textContent = val ?? "";
      }
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

async function loadEvaluationDetail(id) {
  showError("recruiterError", "");
  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/${id}`, { headers: getApiHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError("recruiterError", data.detail || `Failed to load evaluation #${id}`);
      return;
    }

    el("detailTitle").textContent = `${data.jd_title} — ${data.resume_filename}`;
    el("detailMeta").textContent = `Score: ${data.score}% · Evaluated at ${data.timestamp}`;

    const badge = el("detailVerdict");
    badge.textContent = `${data.verdict} Fit`;
    badge.className = `verdict-pill verdict-${data.verdict}`;

    const missing = data.missing_skills || [];
    const missingBox = el("detailMissing");
    missingBox.innerHTML = "";
    if (missing.length) {
      missing.forEach((s) => {
        const chip = document.createElement("span");
        chip.className = "skill-chip";
        chip.textContent = s;
        missingBox.appendChild(chip);
      });
      el("detailMissingWrap").classList.remove("hidden");
    } else {
      el("detailMissingWrap").classList.add("hidden");
    }

    const fixes = (data.feedback || "").split("\n").map((s) => s.trim()).filter(Boolean);
    renderSuggestions(el("detailFixes"), fixes, "No detailed resume-fix suggestions stored.");
    el("detailCard").classList.remove("hidden");
    el("detailCard").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showError("recruiterError", err.message || "Network error occurred.");
  }
}

el("closeDetailBtn").addEventListener("click", () => el("detailCard").classList.add("hidden"));

el("loadHistoryBtn").addEventListener("click", async () => {
  showError("recruiterError", "");
  const btn = el("loadHistoryBtn");
  btn.disabled = true;
  btn.textContent = "Loading...";

  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/history`, { headers: getApiHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError("recruiterError", data.detail || `Failed to fetch history (${res.status}).`);
      return;
    }

    historyRows = Array.isArray(data) ? data : [];
    const jdSelect = el("filterJdTitle");
    const titles = [...new Set(historyRows.map((r) => r.jd_title).filter(Boolean))].sort();
    jdSelect.innerHTML = '<option value="All">All JD Titles</option>';
    titles.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      jdSelect.appendChild(opt);
    });

    renderHistoryTable();
    showToast(`Loaded ${historyRows.length} evaluation(s).`);
  } catch (err) {
    showError("recruiterError", err.message || "Network error occurred.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Load History";
  }
});

el("exportCsvBtn").addEventListener("click", async () => {
  showError("recruiterError", "");
  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/export/csv`, { headers: getApiHeaders() });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      showError("recruiterError", data.detail || `Export failed (${res.status}).`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "evaluations.csv";
    a.click();
    URL.revokeObjectURL(url);
    showToast("CSV exported!");
  } catch (err) {
    showError("recruiterError", err.message || "Network error occurred.");
  }
});

document.querySelectorAll(".v-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".v-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    selectedVerdictChip = chip.dataset.verdict;
    renderHistoryTable();
  });
});

["filterSearch", "filterJdTitle"].forEach((id) => {
  el(id).addEventListener("input", renderHistoryTable);
  el(id).addEventListener("change", renderHistoryTable);
});

el("filterMinScore").addEventListener("input", () => {
  el("minScoreVal").textContent = el("filterMinScore").value;
  renderHistoryTable();
});

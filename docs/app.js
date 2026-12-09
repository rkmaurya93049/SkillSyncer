const API_BASE = "https://rkmaurya-skillsyncer.hf.space";
const MAX_BYTES = 10 * 1024 * 1024;

const el = (id) => document.getElementById(id);

let jdMode = "text";
let historyRows = [];

// Tab switching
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

// Drag & drop helpers
function wireDropzone(dropzoneId, inputId, labelId, defaultLabel) {
  const dz = el(dropzoneId);
  const input = el(inputId);
  const label = el(labelId);

  const updateLabel = () => {
    label.textContent = input.files.length ? input.files[0].name : defaultLabel;
  };

  input.addEventListener("change", updateLabel);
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
      updateLabel();
    }
  });
}

wireDropzone("resumeDropzone", "resumeInput", "resumeFileName", "Click to choose resume or drag & drop");
wireDropzone("jdDropzone", "jdFileInput", "jdFileName", "Click to choose JD file or drag & drop");

// Wake up backend on page load
async function checkBackendHealth() {
  const pill = el("apiStatus");
  const text = el("apiStatusText");
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      pill.className = "status-pill status-online";
      text.textContent = "Backend Online";
      return true;
    }
  } catch {
    // Cold start or unreachable
  }
  pill.className = "status-pill status-offline";
  text.textContent = "Backend Waking / Offline";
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

function showError(boxId, message) {
  const box = el(boxId);
  if (!message) {
    box.classList.add("hidden");
    box.textContent = "";
    return;
  }
  box.textContent = `❌ ${message}`;
  box.classList.remove("hidden");
}

function renderList(listEl, items, emptyMsg) {
  listEl.innerHTML = "";
  const values = Array.isArray(items) && items.length ? items : [emptyMsg];
  values.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    listEl.appendChild(li);
  });
}

// Student evaluation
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
  btn.textContent = "⏳ Evaluating...";
  el("evaluateHint").textContent = "Analyzing resume & generating AI suggestions (cold start can take ~45s)...";

  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/`, {
      method: "POST",
      body: form,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError("studentError", data.detail || `Request failed (${res.status}).`);
      return;
    }

    el("resultTitle").textContent = data.jd_title || "Evaluation Result";
    el("resultMeta").textContent = `Resume: ${data.resume_filename || resumeFile.name}`;

    const badge = el("verdictBadge");
    badge.textContent = `${data.verdict} Fit`;
    badge.className = `verdict-badge verdict-${data.verdict}`;

    el("scoreText").textContent = `${data.score}%`;
    el("scoreBar").style.width = `${Math.min(100, Math.max(0, data.score))}%`;

    el("mSemantic").textContent = `${Math.round((data.semantic_similarity || 0) * 100)}%`;
    el("mMustHave").textContent = `${Math.round((data.must_have_score || 0) * 100)}%`;
    el("mNiceHave").textContent = `${Math.round((data.nice_to_have_score || 0) * 100)}%`;
    el("mDegree").textContent = data.degree_match ? "Matched" : "Not Matched";

    const missing = data.missing_must_have || [];
    const missingContainer = el("missingSkills");
    missingContainer.innerHTML = "";
    if (missing.length) {
      missing.forEach((skill) => {
        const span = document.createElement("span");
        span.className = "skill-pill";
        span.textContent = skill;
        missingContainer.appendChild(span);
      });
      el("missingWrap").classList.remove("hidden");
    } else {
      el("missingWrap").classList.add("hidden");
    }

    const sug = data.suggestions || {};
    renderList(el("sugFixes"), sug.resume_fixes, "No resume fixes returned.");
    renderList(el("sugSkills"), sug.skills_to_add, "No missing skills suggested.");
    renderList(el("sugExp"), sug.experience_suggestions, "No experience suggestions returned.");

    const fallback = el("fallbackNotice");
    if (sug.error) {
      fallback.textContent = `ℹ️ ${sug.error}`;
      fallback.classList.remove("hidden");
    } else {
      fallback.classList.add("hidden");
    }

    el("resultSection").classList.remove("hidden");
    checkBackendHealth();
  } catch (err) {
    showError("studentError", `Network error: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "🚀 Evaluate Resume";
    el("evaluateHint").textContent = "";
  }
});

// Recruiter Dashboard
const savedKey = sessionStorage.getItem("skillsyncer_api_key");
if (savedKey) {
  el("apiKeyInput").value = savedKey;
}

function getApiHeaders() {
  const key = el("apiKeyInput").value.trim();
  if (key) {
    sessionStorage.setItem("skillsyncer_api_key", key);
    return { "X-API-Key": key };
  }
  return {};
}

function renderHistoryTable() {
  const search = el("filterSearch").value.trim().toLowerCase();
  const verdict = el("filterVerdict").value;
  const jdTitle = el("filterJdTitle").value;
  const minScore = Number(el("filterMinScore").value);

  const filtered = historyRows.filter((row) => {
    if (search && !(row.resume_filename || "").toLowerCase().includes(search)) return false;
    if (verdict !== "All" && row.verdict !== verdict) return false;
    if (jdTitle !== "All" && row.jd_title !== jdTitle) return false;
    if (Number(row.score || 0) < minScore) return false;
    return true;
  });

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
        span.className = `verdict-badge verdict-${val}`;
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
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/${id}`, {
      headers: getApiHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError("recruiterError", data.detail || `Failed to load evaluation #${id}`);
      return;
    }

    el("detailTitle").textContent = `${data.jd_title} — ${data.resume_filename}`;
    el("detailMeta").textContent = `Score: ${data.score}% · Evaluated at ${data.timestamp}`;

    const badge = el("detailVerdict");
    badge.textContent = `${data.verdict} Fit`;
    badge.className = `verdict-badge verdict-${data.verdict}`;

    const missing = data.missing_skills || [];
    const missingBox = el("detailMissing");
    missingBox.innerHTML = "";
    if (missing.length) {
      missing.forEach((s) => {
        const span = document.createElement("span");
        span.className = "skill-pill";
        span.textContent = s;
        missingBox.appendChild(span);
      });
      el("detailMissingWrap").classList.remove("hidden");
    } else {
      el("detailMissingWrap").classList.add("hidden");
    }

    const fixes = (data.feedback || "").split("\n").map((s) => s.trim()).filter(Boolean);
    renderList(el("detailFixes"), fixes, "No detailed resume-fix suggestions stored.");
    el("detailCard").classList.remove("hidden");
  } catch (err) {
    showError("recruiterError", `Network error: ${err.message}`);
  }
}

el("loadHistoryBtn").addEventListener("click", async () => {
  showError("recruiterError", "");
  const btn = el("loadHistoryBtn");
  btn.disabled = true;
  btn.textContent = "Loading...";

  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/history`, {
      headers: getApiHeaders(),
    });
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
  } catch (err) {
    showError("recruiterError", `Network error: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Load History";
  }
});

el("exportCsvBtn").addEventListener("click", async () => {
  showError("recruiterError", "");
  try {
    const res = await fetchWithWakeup(`${API_BASE}/evaluate/export/csv`, {
      headers: getApiHeaders(),
    });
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
  } catch (err) {
    showError("recruiterError", `Network error: ${err.message}`);
  }
});

["filterSearch", "filterVerdict", "filterJdTitle"].forEach((id) => {
  el(id).addEventListener("input", renderHistoryTable);
  el(id).addEventListener("change", renderHistoryTable);
});

el("filterMinScore").addEventListener("input", () => {
  el("minScoreVal").textContent = el("filterMinScore").value;
  renderHistoryTable();
});

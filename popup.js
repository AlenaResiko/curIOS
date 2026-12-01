let data = null;
let draftDomains = [];
let draftAlwaysOffDomains = [];
let draftPresets = [];
let draftBlockLists = [];
let editingBlockListId = null;
let countdownTimer = null;
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

const elements = {
  phaseTitle: document.querySelector("#phase-title"),
  phaseLabel: document.querySelector("#phase-label"),
  countdown: document.querySelector("#countdown"),
  timerRing: document.querySelector("#timer-ring"),
  timerNote: document.querySelector("#timer-note"),
  sessionButton: document.querySelector("#session-button"),
  stopSessionButton: document.querySelector("#stop-session-button"),
  dashboardButton: document.querySelector("#dashboard-button"),
  settingsToggle: document.querySelector("#settings-toggle"),
  settingsPanel: document.querySelector("#settings-panel"),
  focusMinutes: document.querySelector("#focus-minutes"),
  breakMinutes: document.querySelector("#break-minutes"),
  settingsForm: document.querySelector("#settings-form"),
  presetList: document.querySelector("#preset-list"),
  presetEditor: document.querySelector("#preset-editor"),
  presetName: document.querySelector("#preset-name"),
  presetDomains: document.querySelector("#preset-domains"),
  presetApply: document.querySelector("#preset-apply"),
  presetCancel: document.querySelector("#preset-cancel"),
  domainInput: document.querySelector("#domain-input"),
  domainAdd: document.querySelector("#domain-add"),
  domainList: document.querySelector("#domain-list"),
  alwaysOffEnabled: document.querySelector("#always-off-enabled"),
  alwaysOffInput: document.querySelector("#always-off-input"),
  alwaysOffAdd: document.querySelector("#always-off-add"),
  alwaysOffList: document.querySelector("#always-off-list"),
  taskForm: document.querySelector("#task-form"),
  taskInput: document.querySelector("#task-input"),
  taskList: document.querySelector("#task-list"),
  taskEmpty: document.querySelector("#task-empty"),
  taskProgress: document.querySelector("#task-progress"),
  historyList: document.querySelector("#history-list"),
  historyEmpty: document.querySelector("#history-empty"),
  clearHistory: document.querySelector("#clear-history"),
  calendarTitle: document.querySelector("#calendar-title"),
  calendar: document.querySelector("#focus-calendar"),
  calendarPrevious: document.querySelector("#calendar-previous"),
  calendarToday: document.querySelector("#calendar-today"),
  calendarNext: document.querySelector("#calendar-next"),
  errorMessage: document.querySelector("#error-message")
};

async function send(type, payload = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...payload });
  if (!response?.ok) throw new Error(response?.error || "Something went wrong.");
  return response.data;
}

function showError(error) {
  elements.errorMessage.textContent = error.message || String(error);
}

function clearError() {
  elements.errorMessage.textContent = "";
}

function savedAlwaysOffDomains() {
  return Array.isArray(data?.settings?.alwaysOffDomains)
    ? data.settings.alwaysOffDomains
    : [];
}

function isAlwaysOffEnabled() {
  return data?.settings?.alwaysOffEnabled !== false;
}

function render() {
  if (!data) return;
  renderTimer();
  renderTasks();
  renderSettings();
  renderHistory();
}

function renderTimer() {
  const active = data.active;
  const phase = active?.phase;
  const focus = phase === "focus";
  const breaking = phase === "break";
  const paused = Boolean(active?.paused);
  const enabledListIds = new Set(data.settings.enabledPresets);
  const blockedDomains = new Set([
    ...data.settings.blockedDomains,
    ...data.settings.blockLists
      .filter((list) => enabledListIds.has(list.id))
      .flatMap((list) => list.domains)
  ]);

  if (elements.phaseTitle) {
    elements.phaseTitle.textContent = paused
      ? "Session paused"
      : focus
      ? "Deep work in progress"
      : breaking
        ? "Take a real break"
        : "Ready to focus?";
  }
  elements.phaseLabel.textContent = paused ? "PAUSED" : focus ? "FOCUS" : breaking ? "BREAK" : "READY";
  elements.timerNote.textContent = paused
    ? "The timer is paused. Focus-session sites are available until you continue."
    : focus
    ? `${blockedDomains.size} domain${blockedDomains.size === 1 ? " is" : "s are"} blocked until break.`
    : breaking
      ? "Focus-session sites are available. The next focus period starts automatically."
      : "Your focus-session sites stay available until you begin.";
  elements.sessionButton.textContent = !active ? "Start focus" : paused ? "Continue" : "Pause";
  elements.sessionButton.classList.toggle("continue", paused);
  elements.stopSessionButton.hidden = !active;
  elements.timerRing.style.setProperty(
    "--ring-color",
    paused ? "var(--muted)" : breaking ? "var(--break)" : "var(--focus)"
  );

  updateCountdown();
}

function updateCountdown() {
  if (!data) return;

  if (!data.active) {
    elements.countdown.textContent = `${String(data.settings.focusMinutes).padStart(2, "0")}:00`;
    elements.timerRing.style.setProperty("--progress", "0deg");
    return;
  }

  const paused = Boolean(data.active.paused);
  const remainingMs = paused
    ? Math.max(0, data.active.remainingMs)
    : Math.max(0, data.active.phaseEndsAt - Date.now());
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const totalMs = data.active.phaseEndsAt - data.active.phaseStartedAt;
  const progress = totalMs > 0 ? Math.min(1, Math.max(0, 1 - remainingMs / totalMs)) : 1;

  elements.countdown.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  elements.timerRing.style.setProperty("--progress", `${progress * 360}deg`);

  if (!paused && remainingMs === 0) refreshState();
}

function renderTasks() {
  elements.taskList.replaceChildren();
  elements.taskEmpty.hidden = data.tasks.length > 0;
  const completed = data.tasks.filter((task) => task.done).length;
  elements.taskProgress.textContent = `${completed} / ${data.tasks.length}`;

  for (const task of data.tasks) {
    const item = document.createElement("li");
    item.className = `task-item${task.done ? " done" : ""}`;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = task.done;
    checkbox.setAttribute("aria-label", `Mark ${task.text} complete`);
    checkbox.addEventListener("change", () => updateTask(task.id, { done: checkbox.checked }));

    const text = document.createElement("span");
    text.textContent = task.text;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-task";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${task.text}`);
    remove.addEventListener("click", () => removeTask(task.id));

    item.append(checkbox, text, remove);
    elements.taskList.append(item);
  }
}

function renderSettings() {
  elements.focusMinutes.value = data.settings.focusMinutes;
  elements.breakMinutes.value = data.settings.breakMinutes;
  elements.presetList.replaceChildren();
  elements.domainList.replaceChildren();
  if (elements.alwaysOffEnabled) {
    elements.alwaysOffEnabled.checked = isAlwaysOffEnabled();
    elements.alwaysOffList.replaceChildren();
  }

  for (const list of draftBlockLists) {
    const row = document.createElement("div");
    row.className = "preset-option";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = draftPresets.includes(list.id);
    checkbox.setAttribute("aria-label", `Enable ${list.name}`);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) {
        draftPresets = [...new Set([...draftPresets, list.id])];
      } else {
        draftPresets = draftPresets.filter((id) => id !== list.id);
      }
    });

    const details = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = list.name;
    const summary = document.createElement("small");
    summary.textContent = list.domains.length
      ? `${list.domains.length} sites · ${list.domains.slice(0, 3).join(", ")}${list.domains.length > 3 ? "…" : ""}`
      : "No sites";
    details.append(name, summary);

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "preset-edit";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => openBlockListEditor(list.id));

    row.append(checkbox, details, edit);
    elements.presetList.append(row);
  }

  for (const domain of draftDomains) {
    const pill = document.createElement("span");
    pill.className = "domain-pill";
    pill.append(document.createTextNode(domain));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-domain";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Remove ${domain}`);
    remove.addEventListener("click", () => {
      draftDomains = draftDomains.filter((item) => item !== domain);
      renderSettings();
    });

    pill.append(remove);
    elements.domainList.append(pill);
  }

  if (elements.alwaysOffList) {
    for (const domain of draftAlwaysOffDomains) {
      const pill = document.createElement("span");
      pill.className = "domain-pill";
      pill.append(document.createTextNode(domain));

      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "remove-domain";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${domain} from Always off`);
      remove.addEventListener("click", () => {
        draftAlwaysOffDomains = draftAlwaysOffDomains.filter((item) => item !== domain);
        renderSettings();
      });

      pill.append(remove);
      elements.alwaysOffList.append(pill);
    }
  }
}

function renderHistory() {
  elements.historyList.replaceChildren();
  elements.historyEmpty.hidden = data.history.length > 0;
  elements.clearHistory.hidden = data.history.length === 0;

  for (const entry of data.history.slice(0, 12)) {
    const item = document.createElement("div");
    item.className = `history-item ${entry.status}`;
    const completedTasks = entry.tasks.filter((task) => task.done).length;
    const taskSummary = entry.tasks.length
      ? `${completedTasks}/${entry.tasks.length} tasks complete`
      : "No tasks attached";
    const when = new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit"
    }).format(entry.endedAt);

    const mark = document.createElement("span");
    mark.className = "history-mark";
    const copy = document.createElement("div");
    const title = document.createElement("p");
    title.className = "history-title";
    title.textContent = entry.status === "completed" ? "Focus completed" : "Focus stopped";
    const meta = document.createElement("p");
    meta.className = "history-meta";
    meta.textContent = `${when} · ${taskSummary}`;
    copy.append(title, meta);
    const actions = document.createElement("div");
    actions.className = "history-actions";
    const duration = document.createElement("span");
    duration.className = "history-duration";
    duration.textContent = `${entry.actualMinutes}m`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "remove-history";
    remove.textContent = "×";
    remove.title = "Remove this session";
    remove.setAttribute("aria-label", `Remove focus session from ${when}`);
    remove.addEventListener("click", () => removeHistoryEntry(entry.id));
    actions.append(duration, remove);

    item.append(mark, copy, actions);
    elements.historyList.append(item);
  }

  renderCalendar();
}

function renderCalendar() {
  if (!elements.calendar) return;

  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const totals = new Map();

  for (const entry of data.history) {
    const key = localDateKey(new Date(entry.endedAt));
    totals.set(key, (totals.get(key) || 0) + Number(entry.actualMinutes || 0));
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();

  elements.calendarTitle.textContent = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric"
  }).format(calendarMonth);
  elements.calendar.replaceChildren();

  for (const weekday of ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]) {
    const label = document.createElement("div");
    label.className = "calendar-weekday";
    label.textContent = weekday;
    elements.calendar.append(label);
  }

  for (let blank = 0; blank < new Date(year, month, 1).getDay(); blank += 1) {
    const spacer = document.createElement("div");
    spacer.className = "calendar-day calendar-blank";
    elements.calendar.append(spacer);
  }

  const todayKey = localDateKey(new Date());
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = new Date(year, month, day);
    const dateKey = localDateKey(date);
    const minutes = totals.get(dateKey) || 0;
    const cell = document.createElement("div");
    cell.className = `calendar-day${dateKey === todayKey ? " today" : ""}`;
    cell.style.backgroundColor = calendarFocusColor(minutes);
    cell.title = `${date.toLocaleDateString()}: ${formatMinutes(minutes)} focused (10h color scale)`;

    const number = document.createElement("span");
    number.className = "calendar-date";
    number.textContent = String(day);
    const total = document.createElement("strong");
    total.className = "calendar-total";
    total.textContent = formatMinutes(minutes);
    cell.append(number, total);
    elements.calendar.append(cell);
  }
}

function calendarFocusColor(minutes) {
  const ratio = Math.min(1, Math.max(0, Number(minutes) / 600));
  const grey = [236, 233, 227];
  const turquoise = [38, 183, 173];
  const channels = grey.map((start, index) => (
    Math.round(start + (turquoise[index] - start) * ratio)
  ));
  return `rgb(${channels.join(", ")})`;
}

function localDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatMinutes(minutes) {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

async function removeHistoryEntry(id) {
  clearError();
  try {
    data = await send("DELETE_HISTORY_ENTRY", { id });
    renderHistory();
  } catch (error) {
    showError(error);
  }
}

async function refreshState() {
  try {
    const nextData = await send("GET_STATE");
    const phaseChanged = data?.active?.phase !== nextData.active?.phase;
    const settingsChanged = JSON.stringify(data?.settings) !== JSON.stringify(nextData.settings);
    data = nextData;
    if (phaseChanged || settingsChanged) {
      draftDomains = [...data.settings.blockedDomains];
      draftAlwaysOffDomains = [...savedAlwaysOffDomains()];
      draftPresets = [...data.settings.enabledPresets];
      draftBlockLists = structuredClone(data.settings.blockLists);
    }
    render();
  } catch (error) {
    showError(error);
  }
}

async function updateTask(id, changes) {
  clearError();
  const tasks = data.tasks.map((task) => task.id === id ? { ...task, ...changes } : task);
  try {
    data = await send("SAVE_TASKS", { tasks });
    renderTasks();
  } catch (error) {
    showError(error);
  }
}

async function removeTask(id) {
  clearError();
  try {
    data = await send("SAVE_TASKS", { tasks: data.tasks.filter((task) => task.id !== id) });
    renderTasks();
  } catch (error) {
    showError(error);
  }
}

function normalizeDomain(value) {
  const raw = value.trim().toLowerCase();
  if (!raw) return null;

  try {
    const hostname = new URL(raw.includes("://") ? raw : `https://${raw}`).hostname;
    const normalized = hostname.replace(/^www\./, "").replace(/\.$/, "");
    if (!normalized || (!normalized.includes(".") && normalized !== "localhost")) return null;
    return normalized;
  } catch {
    return null;
  }
}

function addDraftDomain() {
  clearError();
  const domain = normalizeDomain(elements.domainInput.value);
  if (!domain) {
    showError(new Error("Enter a domain such as youtube.com."));
    return;
  }
  if (!draftDomains.includes(domain)) draftDomains.push(domain);
  elements.domainInput.value = "";
  renderSettings();
}

function addAlwaysOffDomain() {
  clearError();
  const domain = normalizeDomain(elements.alwaysOffInput.value);
  if (!domain) {
    showError(new Error("Enter a domain such as example.com."));
    return;
  }
  if (!draftAlwaysOffDomains.includes(domain)) draftAlwaysOffDomains.push(domain);
  elements.alwaysOffInput.value = "";
  renderSettings();
}

function openBlockListEditor(id) {
  const list = draftBlockLists.find((item) => item.id === id);
  if (!list) return;

  editingBlockListId = id;
  elements.presetName.value = list.name;
  elements.presetDomains.value = list.domains.join("\n");
  elements.presetEditor.hidden = false;
  elements.presetName.focus();
}

function closeBlockListEditor() {
  editingBlockListId = null;
  elements.presetEditor.hidden = true;
}

function applyBlockListEdit() {
  clearError();
  const name = elements.presetName.value.trim();
  const domains = [...new Set(elements.presetDomains.value
    .split(/[\n,]+/)
    .map(normalizeDomain)
    .filter(Boolean))];

  if (!name) {
    showError(new Error("Give this block list a name."));
    return;
  }
  if (!domains.length) {
    showError(new Error("Add at least one valid domain to this block list."));
    return;
  }

  draftBlockLists = draftBlockLists.map((list) => list.id === editingBlockListId
    ? { ...list, name: name.slice(0, 60), domains }
    : list);
  closeBlockListEditor();
  renderSettings();
}

elements.sessionButton.addEventListener("click", async () => {
  clearError();
  elements.sessionButton.disabled = true;
  try {
    const action = !data.active
      ? "START_SESSION"
      : data.active.paused
        ? "RESUME_SESSION"
        : "PAUSE_SESSION";
    data = await send(action);
    render();
  } catch (error) {
    showError(error);
  } finally {
    elements.sessionButton.disabled = false;
  }
});

elements.stopSessionButton.addEventListener("click", async () => {
  clearError();
  elements.stopSessionButton.disabled = true;
  try {
    data = await send("STOP_SESSION");
    render();
  } catch (error) {
    showError(error);
  } finally {
    elements.stopSessionButton.disabled = false;
  }
});

elements.dashboardButton?.addEventListener("click", async () => {
  await chrome.tabs.create({ url: chrome.runtime.getURL("dashboard.html") });
  window.close();
});

elements.settingsToggle?.addEventListener("click", () => {
  const willOpen = elements.settingsPanel.hidden;
  elements.settingsPanel.hidden = !willOpen;
  elements.settingsToggle.setAttribute("aria-expanded", String(willOpen));
});

elements.taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const text = elements.taskInput.value.trim();
  if (!text) return;
  clearError();
  try {
    data = await send("SAVE_TASKS", {
      tasks: [...data.tasks, { id: crypto.randomUUID(), text, done: false }]
    });
    elements.taskInput.value = "";
    renderTasks();
  } catch (error) {
    showError(error);
  }
});

elements.domainAdd.addEventListener("click", addDraftDomain);
elements.alwaysOffAdd?.addEventListener("click", addAlwaysOffDomain);
elements.presetApply.addEventListener("click", applyBlockListEdit);
elements.presetCancel.addEventListener("click", closeBlockListEditor);

elements.domainInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addDraftDomain();
  }
});

elements.alwaysOffInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addAlwaysOffDomain();
  }
});

elements.alwaysOffEnabled?.addEventListener("change", async () => {
  clearError();
  elements.alwaysOffEnabled.disabled = true;
  try {
    data = await send("SET_ALWAYS_OFF_ENABLED", {
      enabled: elements.alwaysOffEnabled.checked,
      domains: draftAlwaysOffDomains
    });
    draftAlwaysOffDomains = [...savedAlwaysOffDomains()];
    render();
  } catch (error) {
    showError(error);
    elements.alwaysOffEnabled.checked = isAlwaysOffEnabled();
  } finally {
    elements.alwaysOffEnabled.disabled = false;
  }
});

elements.settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError();
  try {
    data = await send("SAVE_SETTINGS", {
      settings: {
        focusMinutes: elements.focusMinutes.value,
        breakMinutes: elements.breakMinutes.value,
        enabledPresets: draftPresets,
        blockLists: draftBlockLists,
        blockedDomains: draftDomains,
        alwaysOffEnabled: isAlwaysOffEnabled(),
        alwaysOffDomains: draftAlwaysOffDomains
      }
    });
    draftDomains = [...data.settings.blockedDomains];
    draftAlwaysOffDomains = [...savedAlwaysOffDomains()];
    draftPresets = [...data.settings.enabledPresets];
    draftBlockLists = structuredClone(data.settings.blockLists);
    closeBlockListEditor();
    render();
  } catch (error) {
    showError(error);
  }
});

elements.clearHistory.addEventListener("click", async () => {
  clearError();
  try {
    data = await send("CLEAR_HISTORY");
    renderHistory();
  } catch (error) {
    showError(error);
  }
});

elements.calendarPrevious?.addEventListener("click", () => {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
  renderCalendar();
});

elements.calendarToday?.addEventListener("click", () => {
  const today = new Date();
  calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  renderCalendar();
});

elements.calendarNext?.addEventListener("click", () => {
  calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
  renderCalendar();
});

(async function initialize() {
  await refreshState();
  draftDomains = [...data.settings.blockedDomains];
  draftAlwaysOffDomains = [...savedAlwaysOffDomains()];
  draftPresets = [...data.settings.enabledPresets];
  draftBlockLists = structuredClone(data.settings.blockLists);
  render();
  countdownTimer = window.setInterval(updateCountdown, 1000);
})();

chrome.storage.onChanged.addListener((_changes, areaName) => {
  if (areaName === "local") refreshState();
});

const STORAGE_KEY = "focusPeriodData";
const PHASE_ALARM = "focus-period-phase-end";
const MAX_HISTORY = 500;
const DEFAULT_BLOCK_LISTS = [
  {
    id: "no-social",
    name: "No social",
    domains: [
      "youtube.com",
      "instagram.com",
      "facebook.com",
      "x.com",
      "twitter.com",
      "tiktok.com",
      "reddit.com",
      "linkedin.com",
      "threads.net"
    ]
  }
];

const DEFAULT_DATA = {
  settings: {
    focusMinutes: 25,
    breakMinutes: 5,
    enabledPresets: [],
    blockLists: DEFAULT_BLOCK_LISTS,
    blockedDomains: ["youtube.com", "bbc.com", "bbc.co.uk"],
    alwaysOffEnabled: true,
    alwaysOffDomains: []
  },
  tasks: [],
  active: null,
  history: []
};

let operationQueue = Promise.resolve();

function runSerially(operation) {
  operationQueue = operationQueue.then(operation, operation);
  return operationQueue;
}

async function readData() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return mergeData(stored[STORAGE_KEY]);
}

function mergeData(data) {
  if (!data) return structuredClone(DEFAULT_DATA);

  const blockLists = normalizeBlockLists(data.settings?.blockLists);
  const blockListIds = new Set(blockLists.map((list) => list.id));

  return {
    settings: {
      ...DEFAULT_DATA.settings,
      ...(data.settings || {}),
      enabledPresets: Array.isArray(data.settings?.enabledPresets)
        ? data.settings.enabledPresets.filter((preset) => blockListIds.has(preset))
        : [],
      blockLists,
      blockedDomains: Array.isArray(data.settings?.blockedDomains)
        ? data.settings.blockedDomains
        : [...DEFAULT_DATA.settings.blockedDomains],
      alwaysOffEnabled: data.settings?.alwaysOffEnabled !== false,
      alwaysOffDomains: Array.isArray(data.settings?.alwaysOffDomains)
        ? normalizeDomains(data.settings.alwaysOffDomains)
        : []
    },
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
    active: data.active || null,
    history: Array.isArray(data.history) ? data.history : []
  };
}

async function writeData(data) {
  await chrome.storage.local.set({ [STORAGE_KEY]: data });
}

function blockingRules(domains, startingId, extensionPath, priority = 1) {
  return domains.map((domain, index) => ({
    id: startingId + index,
    priority,
    action: {
      type: "redirect",
      redirect: { extensionPath }
    },
    condition: {
      requestDomains: [domain],
      resourceTypes: ["main_frame"]
    }
  }));
}

function effectiveBlockedDomains(settings) {
  const enabledIds = new Set(settings.enabledPresets);
  const presetDomains = settings.blockLists
    .filter((list) => enabledIds.has(list.id))
    .flatMap((list) => list.domains);
  return [...new Set([...settings.blockedDomains, ...presetDomains])];
}

async function syncBlocking(data) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing.map((rule) => rule.id);
  const alwaysOffDomains = data.settings.alwaysOffEnabled
    ? data.settings.alwaysOffDomains
    : [];
  const alwaysOffSet = new Set(alwaysOffDomains);
  const focusDomains = data.active?.phase === "focus" && !data.active.paused
    ? effectiveBlockedDomains(data.settings).filter((domain) => !alwaysOffSet.has(domain))
    : [];
  const addRules = [
    ...blockingRules(alwaysOffDomains, 1, "/always-off.html", 2),
    ...blockingRules(focusDomains, alwaysOffDomains.length + 1, "/blocked.html")
  ];

  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

function isBlockedUrl(url, domains) {
  try {
    const hostname = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return domains.some((domain) => (
      hostname === domain || hostname.endsWith(`.${domain}`)
    ));
  } catch {
    return false;
  }
}

async function redirectBlockedTabs(data, tabs) {
  const alwaysOffDomains = data.settings.alwaysOffEnabled
    ? data.settings.alwaysOffDomains
    : [];
  const focusDomains = data.active?.phase === "focus" && !data.active.paused
    ? effectiveBlockedDomains(data.settings)
    : [];
  if (!alwaysOffDomains.length && !focusDomains.length) return;

  const candidates = tabs || await chrome.tabs.query({});
  await Promise.all(candidates.map(async (tab) => {
    if (tab.id == null) return;

    const extensionPage = isBlockedUrl(tab.url, alwaysOffDomains)
      ? "always-off.html"
      : isBlockedUrl(tab.url, focusDomains)
        ? "blocked.html"
        : null;
    if (!extensionPage) return;

    try {
      await chrome.tabs.update(tab.id, {
        url: chrome.runtime.getURL(extensionPage)
      });
    } catch (error) {
      console.warn(`Could not redirect blocked tab ${tab.id}:`, error);
    }
  }));
}

async function syncAlarmAndBadge(data) {
  await chrome.alarms.clear(PHASE_ALARM);

  if (!data.active) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  if (data.active.paused) {
    await chrome.action.setBadgeBackgroundColor({ color: "#718078" });
    await chrome.action.setBadgeText({ text: "PAU" });
    return;
  }

  await chrome.alarms.create(PHASE_ALARM, { when: data.active.phaseEndsAt });
  const isFocus = data.active.phase === "focus";
  await chrome.action.setBadgeBackgroundColor({
    color: isFocus ? "#D8553F" : "#2F8F72"
  });
  await chrome.action.setBadgeText({ text: isFocus ? "FOC" : "BRK" });
}

function snapshotTasks(tasks) {
  return tasks.map(({ id, text, done }) => ({ id, text, done }));
}

function focusHistoryEntry(data, endedAt, status) {
  const active = data.active;
  const elapsedUntil = active.paused ? active.pausedAt : endedAt;
  const elapsedMs = Math.max(0, elapsedUntil - active.phaseStartedAt);

  return {
    id: crypto.randomUUID(),
    startedAt: active.phaseStartedAt,
    endedAt,
    plannedMinutes: data.settings.focusMinutes,
    actualMinutes: Math.max(1, Math.round(elapsedMs / 60000)),
    status,
    tasks: snapshotTasks(data.tasks)
  };
}

async function startSession() {
  const data = await readData();
  if (data.active) return data;

  const now = Date.now();
  data.active = {
    id: crypto.randomUUID(),
    phase: "focus",
    phaseStartedAt: now,
    phaseEndsAt: now + data.settings.focusMinutes * 60000
  };

  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  await syncAlarmAndBadge(data);
  return data;
}

async function stopSession() {
  const data = await readData();
  if (!data.active) return data;

  if (data.active.phase === "focus") {
    data.history.unshift(focusHistoryEntry(data, Date.now(), "stopped"));
    data.history = data.history.slice(0, MAX_HISTORY);
  }

  data.active = null;
  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  await syncAlarmAndBadge(data);
  return data;
}

async function pauseSession() {
  const data = await readData();
  if (!data.active || data.active.paused) return data;

  const now = Date.now();
  if (data.active.phaseEndsAt <= now) return advancePhase();

  data.active.paused = true;
  data.active.pausedAt = now;
  data.active.remainingMs = Math.max(0, data.active.phaseEndsAt - now);

  await writeData(data);
  await syncBlocking(data);
  await syncAlarmAndBadge(data);
  return data;
}

async function resumeSession() {
  const data = await readData();
  if (!data.active || !data.active.paused) return data;

  const now = Date.now();
  const pausedDuration = Math.max(0, now - data.active.pausedAt);
  data.active.phaseStartedAt += pausedDuration;
  data.active.phaseEndsAt = now + Math.max(0, data.active.remainingMs);
  delete data.active.paused;
  delete data.active.pausedAt;
  delete data.active.remainingMs;

  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  await syncAlarmAndBadge(data);
  return data;
}

async function advancePhase() {
  const data = await readData();
  if (!data.active) return data;

  if (data.active.paused) {
    await syncBlocking(data);
    await syncAlarmAndBadge(data);
    return data;
  }

  const now = Date.now();
  if (data.active.phaseEndsAt > now + 1000) {
    await syncAlarmAndBadge(data);
    return data;
  }

  if (data.active.phase === "focus") {
    data.history.unshift(
      focusHistoryEntry(data, data.active.phaseEndsAt, "completed")
    );
    data.history = data.history.slice(0, MAX_HISTORY);
    data.active.phase = "break";
    data.active.phaseStartedAt = now;
    data.active.phaseEndsAt = now + data.settings.breakMinutes * 60000;
  } else {
    data.active.phase = "focus";
    data.active.phaseStartedAt = now;
    data.active.phaseEndsAt = now + data.settings.focusMinutes * 60000;
  }

  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  await syncAlarmAndBadge(data);
  return data;
}

async function saveSettings(settings) {
  const data = await readData();
  const blockLists = normalizeBlockLists(settings.blockLists);
  const blockListIds = new Set(blockLists.map((list) => list.id));
  data.settings = {
    focusMinutes: clampInteger(settings.focusMinutes, 1, 180),
    breakMinutes: clampInteger(settings.breakMinutes, 1, 60),
    enabledPresets: Array.isArray(settings.enabledPresets)
      ? [...new Set(settings.enabledPresets)].filter((preset) => blockListIds.has(preset))
      : [],
    blockLists,
    blockedDomains: normalizeDomains(settings.blockedDomains),
    alwaysOffEnabled: typeof settings.alwaysOffEnabled === "boolean"
      ? settings.alwaysOffEnabled
      : data.settings.alwaysOffEnabled,
    alwaysOffDomains: Array.isArray(settings.alwaysOffDomains)
      ? normalizeDomains(settings.alwaysOffDomains)
      : data.settings.alwaysOffDomains
  };

  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  return data;
}

async function setAlwaysOffEnabled(enabled, domains) {
  const data = await readData();
  data.settings.alwaysOffEnabled = Boolean(enabled);
  if (Array.isArray(domains)) {
    data.settings.alwaysOffDomains = normalizeDomains(domains);
  }

  await writeData(data);
  await syncBlocking(data);
  await redirectBlockedTabs(data);
  return data;
}

async function saveTasks(tasks) {
  const data = await readData();
  data.tasks = Array.isArray(tasks)
    ? tasks
        .filter((task) => typeof task.text === "string" && task.text.trim())
        .slice(0, 30)
        .map((task) => ({
          id: typeof task.id === "string" ? task.id : crypto.randomUUID(),
          text: task.text.trim().slice(0, 160),
          done: Boolean(task.done)
        }))
    : [];

  await writeData(data);
  return data;
}

async function clearHistory() {
  const data = await readData();
  data.history = [];
  await writeData(data);
  return data;
}

async function deleteHistoryEntry(id) {
  const data = await readData();
  data.history = data.history.filter((entry) => entry.id !== id);
  await writeData(data);
  return data;
}

function clampInteger(value, minimum, maximum) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) return minimum;
  return Math.min(maximum, Math.max(minimum, number));
}

function normalizeDomains(domains) {
  if (!Array.isArray(domains)) return [];

  return [...new Set(domains
    .map((domain) => String(domain).trim().toLowerCase())
    .filter(Boolean))]
    .slice(0, 100);
}

function normalizeBlockLists(blockLists) {
  const source = Array.isArray(blockLists) && blockLists.length
    ? blockLists
    : DEFAULT_BLOCK_LISTS;

  return source
    .filter((list) => list && typeof list === "object")
    .slice(0, 20)
    .map((list, index) => ({
      id: typeof list.id === "string" && list.id
        ? list.id.slice(0, 80)
        : `list-${index}-${crypto.randomUUID()}`,
      name: typeof list.name === "string" && list.name.trim()
        ? list.name.trim().slice(0, 60)
        : `Block list ${index + 1}`,
      domains: normalizeDomains(list.domains)
    }));
}

async function reconcile() {
  const data = await readData();
  if (data.active && !data.active.paused && data.active.phaseEndsAt <= Date.now()) {
    return advancePhase();
  }

  await syncBlocking(data);
  await redirectBlockedTabs(data);
  await syncAlarmAndBadge(data);
  return data;
}

chrome.runtime.onInstalled.addListener(() => {
  runSerially(reconcile);
});

chrome.runtime.onStartup.addListener(() => {
  runSerially(reconcile);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === PHASE_ALARM) runSerially(advancePhase);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;

  runSerially(async () => {
    const data = await readData();
    await redirectBlockedTabs(data, [{ ...tab, id: tabId, url: changeInfo.url }]);
  });
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const operations = {
    GET_STATE: reconcile,
    START_SESSION: startSession,
    PAUSE_SESSION: pauseSession,
    RESUME_SESSION: resumeSession,
    STOP_SESSION: stopSession,
    SAVE_SETTINGS: () => saveSettings(message.settings),
    SET_ALWAYS_OFF_ENABLED: () => setAlwaysOffEnabled(message.enabled, message.domains),
    SAVE_TASKS: () => saveTasks(message.tasks),
    DELETE_HISTORY_ENTRY: () => deleteHistoryEntry(message.id),
    CLEAR_HISTORY: clearHistory
  };

  const operation = operations[message?.type];
  if (!operation) return false;

  runSerially(operation)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => {
      console.error(error);
      sendResponse({ ok: false, error: error.message });
    });

  return true;
});

runSerially(reconcile);

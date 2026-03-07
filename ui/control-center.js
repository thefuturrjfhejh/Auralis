const els = {
  openIslandBtn: document.getElementById("openIslandBtn"),
  hotkeyPreview: document.getElementById("hotkeyPreview"),
  quickHotkeyPreview: document.getElementById("quickHotkeyPreview"),
  captureHotkeyBtn: document.getElementById("captureHotkeyBtn"),
  captureQuickHotkeyBtn: document.getElementById("captureQuickHotkeyBtn"),
  saveHotkeyBtn: document.getElementById("saveHotkeyBtn"),
  saveQuickHotkeyBtn: document.getElementById("saveQuickHotkeyBtn"),
  controlCenterHotkey: document.getElementById("controlCenterHotkey"),
  autoPasteToggle: document.getElementById("autoPasteToggle"),
  polishToggle: document.getElementById("polishToggle"),
  languageSelect: document.getElementById("languageSelect"),
  modelText: document.getElementById("modelText"),
  apiKeyInput: document.getElementById("apiKeyInput"),
  saveApiKeyBtn: document.getElementById("saveApiKeyBtn"),
  clearApiKeyBtn: document.getElementById("clearApiKeyBtn"),
  extraInstructions: document.getElementById("extraInstructions"),
  saveExtraInstructionsBtn: document.getElementById("saveExtraInstructionsBtn"),
  testApiBtn: document.getElementById("testApiBtn"),
  healthLongShortcut: document.getElementById("healthLongShortcut"),
  healthQuickShortcut: document.getElementById("healthQuickShortcut"),
  healthControlShortcut: document.getElementById("healthControlShortcut"),
  healthLanguageShortcuts: document.getElementById("healthLanguageShortcuts"),
  healthQuickState: document.getElementById("healthQuickState"),
  healthQuickDetail: document.getElementById("healthQuickDetail"),
  healthMicState: document.getElementById("healthMicState"),
  healthMicDetail: document.getElementById("healthMicDetail"),
  healthApiState: document.getElementById("healthApiState"),
  healthApiDetail: document.getElementById("healthApiDetail"),
  healthPasteState: document.getElementById("healthPasteState"),
  healthPasteDetail: document.getElementById("healthPasteDetail"),
  healthWarnings: document.getElementById("healthWarnings"),
  languageShortcutRows: document.getElementById("languageShortcutRows"),
  saveLanguageShortcutsBtn: document.getElementById("saveLanguageShortcutsBtn"),
  statusLine: document.getElementById("statusLine")
};

const state = {
  config: {
    hotkey: "CommandOrControl+Shift+Space",
    quickHotkey: "CommandOrControl+Alt+Space",
    controlCenterHotkey: "CommandOrControl+Shift+,",
    autoPaste: true,
    polishText: true,
    outputLanguage: "Auto (No translation)",
    extraInstructions: "",
    model: "gemini-3.1-flash-lite-preview",
    languageShortcuts: []
  },
  languages: [],
  shortcutRows: [],
  captureTarget: "",
  pendingHotkeys: {
    hotkey: "",
    quickHotkey: ""
  },
  health: {
    shortcuts: {
      hotkey: { requested: "", effective: "", registered: false, message: "" },
      quickHotkey: { requested: "", effective: "", registered: false, message: "" },
      controlCenter: { requested: "", effective: "", registered: false, message: "" },
      languageShortcuts: []
    },
    quickEngine: {
      state: "idle",
      lastHoldDurationMs: 0,
      minHoldDurationMs: 180,
      degraded: false,
      lastMessage: ""
    },
    microphone: {
      state: "unknown",
      lastError: ""
    },
    api: {
      keyPresent: false,
      keySource: "missing",
      model: "gemini-3.1-flash-lite-preview",
      lastPingAt: "",
      lastPingOk: null,
      lastPingMessage: ""
    },
    paste: {
      lastAttemptAt: "",
      lastSuccess: null,
      lastError: ""
    },
    hotkeyWarnings: [],
    effectiveHotkeys: {
      hotkey: "",
      quickHotkey: ""
    }
  }
};

function formatHotkey(hotkey) {
  return (hotkey || "")
    .replace("CommandOrControl", "Ctrl")
    .replace("Super", "Win")
    .replace(/\+/g, " + ");
}

function setStatus(text) {
  els.statusLine.textContent = text;
}

function setCaptureTarget(target) {
  state.captureTarget = target;

  els.captureHotkeyBtn.textContent = target === "hotkey" ? "Press Keys..." : "Capture";
  els.captureQuickHotkeyBtn.textContent = target === "quickHotkey" ? "Press Keys..." : "Capture";
  els.saveHotkeyBtn.disabled = !state.pendingHotkeys.hotkey;
  els.saveQuickHotkeyBtn.disabled = !state.pendingHotkeys.quickHotkey;
}

function applyConfig(nextConfig) {
  state.config = { ...state.config, ...nextConfig };
  if (Array.isArray(nextConfig?.hotkeyWarnings)) {
    state.health.hotkeyWarnings = [...nextConfig.hotkeyWarnings];
  }
  if (nextConfig?.effectiveHotkeys && typeof nextConfig.effectiveHotkeys === "object") {
    state.health.effectiveHotkeys = {
      ...state.health.effectiveHotkeys,
      ...nextConfig.effectiveHotkeys
    };
  }
  state.pendingHotkeys.hotkey = "";
  state.pendingHotkeys.quickHotkey = "";
  setCaptureTarget("");

  els.hotkeyPreview.textContent = formatHotkey(state.config.hotkey);
  els.quickHotkeyPreview.textContent = formatHotkey(state.config.quickHotkey);
  els.controlCenterHotkey.textContent = formatHotkey(state.config.controlCenterHotkey);
  els.autoPasteToggle.checked = state.config.autoPaste;
  els.polishToggle.checked = state.config.polishText;
  els.modelText.value = state.config.model;
  els.extraInstructions.value = state.config.extraInstructions || "";
  els.languageSelect.value = state.config.outputLanguage;
  renderLanguageShortcutRows();
  renderHealth();
}

function formatTime(isoString) {
  if (!isoString) {
    return "Never";
  }

  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "Invalid time";
  }
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
}

function renderShortcutLine(healthShortcut) {
  const requested = formatHotkey(healthShortcut?.requested || "");
  const effective = formatHotkey(healthShortcut?.effective || "");
  const status = healthShortcut?.registered ? "OK" : "FAIL";
  const details = healthShortcut?.message || "";
  return `Req: ${requested || "-"} | Runtime: ${effective || "-"} | ${status} | ${details}`;
}

function applyHealth(nextHealth) {
  if (!nextHealth || typeof nextHealth !== "object") {
    return;
  }

  state.health = {
    ...state.health,
    ...nextHealth,
    shortcuts: {
      ...state.health.shortcuts,
      ...(nextHealth.shortcuts || {})
    },
    quickEngine: {
      ...state.health.quickEngine,
      ...(nextHealth.quickEngine || {})
    },
    microphone: {
      ...state.health.microphone,
      ...(nextHealth.microphone || {})
    },
    api: {
      ...state.health.api,
      ...(nextHealth.api || {})
    },
    paste: {
      ...state.health.paste,
      ...(nextHealth.paste || {})
    }
  };
  renderHealth();
}

function renderHealth() {
  els.healthLongShortcut.textContent = renderShortcutLine(state.health.shortcuts.hotkey);
  els.healthQuickShortcut.textContent = renderShortcutLine(state.health.shortcuts.quickHotkey);
  els.healthControlShortcut.textContent = renderShortcutLine(state.health.shortcuts.controlCenter);

  const languageRows = Array.isArray(state.health.shortcuts.languageShortcuts)
    ? state.health.shortcuts.languageShortcuts
    : [];
  const languageOk = languageRows.filter((entry) => entry?.registered).length;
  const languageTotal = languageRows.filter((entry) => entry?.hotkey).length;
  els.healthLanguageShortcuts.textContent = `Language shortcuts: ${languageOk}/${languageTotal} registered`;

  const quick = state.health.quickEngine;
  els.healthQuickState.textContent =
    `State: ${quick.state || "idle"} | Hold: ${quick.lastHoldDurationMs || 0}ms ` +
    `(min ${quick.minHoldDurationMs || 180}ms)` +
    (quick.degraded ? " | degraded" : "");
  els.healthQuickDetail.textContent = quick.lastMessage || "";

  const mic = state.health.microphone;
  els.healthMicState.textContent = `State: ${mic.state || "unknown"}`;
  els.healthMicDetail.textContent = mic.lastError || "No microphone errors.";

  const api = state.health.api;
  const apiOkText =
    api.lastPingOk === null ? "not tested" : api.lastPingOk ? "healthy" : "failed";
  const apiKeySourceText = api.keyPresent ? ` | Source: ${api.keySource || "unknown"}` : "";
  document.body.dataset.apiState = api.lastPingOk === true ? "healthy" : api.keyPresent ? "armed" : "missing";
  els.healthApiState.textContent =
    `Key: ${api.keyPresent ? "present" : "missing"}${apiKeySourceText} | Model: ${api.model || "-"} | Ping: ${apiOkText}`;
  els.healthApiDetail.textContent =
    `${api.lastPingMessage || "No API test yet."} (Last: ${formatTime(api.lastPingAt)})`;

  const paste = state.health.paste;
  const pasteResult =
    paste.lastSuccess === null ? "no attempts" : paste.lastSuccess ? "success" : "failed";
  els.healthPasteState.textContent = `Last paste attempt: ${pasteResult}`;
  els.healthPasteDetail.textContent =
    `${paste.lastError || "No paste errors."} (Last: ${formatTime(paste.lastAttemptAt)})`;

  els.healthWarnings.innerHTML = "";
  const warnings = Array.isArray(state.health.hotkeyWarnings) ? state.health.hotkeyWarnings : [];
  warnings.forEach((warning) => {
    const row = document.createElement("div");
    row.className = "health-warning";
    row.textContent = warning;
    els.healthWarnings.appendChild(row);
  });
}

function renderLanguageSelect() {
  els.languageSelect.innerHTML = "";
  state.languages.forEach((language) => {
    const option = document.createElement("option");
    option.value = language;
    option.textContent = language;
    els.languageSelect.appendChild(option);
  });
  els.languageSelect.value = state.config.outputLanguage;
}

function renderLanguageShortcutRows() {
  const source = Array.isArray(state.config.languageShortcuts) ? state.config.languageShortcuts : [];
  els.languageShortcutRows.innerHTML = "";
  state.shortcutRows = [];

  for (let i = 0; i < 10; i += 1) {
    const item = source[i] || { hotkey: "", language: "Auto (No translation)" };
    const row = document.createElement("div");
    row.className = "shortcut-item";

    const slot = document.createElement("span");
    slot.className = "slot";
    slot.textContent = String(i + 1);

    const languageSelect = document.createElement("select");
    state.languages.forEach((language) => {
      const option = document.createElement("option");
      option.value = language;
      option.textContent = language;
      languageSelect.appendChild(option);
    });
    languageSelect.value = state.languages.includes(item.language)
      ? item.language
      : "Auto (No translation)";

    const hotkeyInput = document.createElement("input");
    hotkeyInput.type = "text";
    hotkeyInput.value = item.hotkey || "";
    hotkeyInput.placeholder = "CommandOrControl+Alt+A";

    row.appendChild(slot);
    row.appendChild(languageSelect);
    row.appendChild(hotkeyInput);
    els.languageShortcutRows.appendChild(row);

    state.shortcutRows.push({ languageSelect, hotkeyInput });
  }
}

function normalizeHotkeyKey(eventKey) {
  const keyMap = {
    " ": "Space",
    Escape: "Esc",
    Enter: "Enter",
    Tab: "Tab",
    Backspace: "Backspace",
    Delete: "Delete",
    Insert: "Insert",
    Home: "Home",
    End: "End",
    PageUp: "PageUp",
    PageDown: "PageDown",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right"
  };

  if (keyMap[eventKey]) {
    return keyMap[eventKey];
  }
  if (/^[a-zA-Z0-9]$/.test(eventKey)) {
    return eventKey.toUpperCase();
  }
  if (/^F\d{1,2}$/i.test(eventKey)) {
    return eventKey.toUpperCase();
  }
  return "";
}

function acceleratorFromEvent(event) {
  const modifierOnly = ["Control", "Shift", "Alt", "Meta"];
  if (modifierOnly.includes(event.key)) {
    return { error: "Press a non-modifier key with at least one modifier." };
  }

  const modifiers = [];
  if (event.ctrlKey || event.metaKey) {
    modifiers.push("CommandOrControl");
  }
  if (event.altKey) {
    modifiers.push("Alt");
  }
  if (event.shiftKey) {
    modifiers.push("Shift");
  }
  if (!modifiers.length) {
    return { error: "Use at least one modifier key (Ctrl/Alt/Shift)." };
  }

  const normalizedKey = normalizeHotkeyKey(event.key);
  if (!normalizedKey) {
    return { error: "This key is not supported for shortcut capture." };
  }

  return { accelerator: [...modifiers, normalizedKey].join("+") };
}

async function savePendingHotkey(field) {
  const pending = state.pendingHotkeys[field];
  if (!pending) {
    return;
  }

  const updated = await window.auralis.updateConfig({ [field]: pending });
  applyConfig(updated);

  const effective = updated?.effectiveHotkeys?.[field] || "";
  const label = field === "quickHotkey" ? "Quick mode shortcut" : "Dictation shortcut";
  if (!effective) {
    setStatus(`${label} saved, but runtime registration failed. Check Health.`);
    return;
  }
  if (effective !== pending) {
    setStatus(`${label} saved. Runtime fallback active: ${formatHotkey(effective)}.`);
    return;
  }
  setStatus(`${label} updated to ${formatHotkey(updated[field])}.`);
}

function collectLanguageShortcutDraft() {
  return state.shortcutRows.map((row) => ({
    language: row.languageSelect.value,
    hotkey: row.hotkeyInput.value.trim()
  }));
}

function registerEvents() {
  els.openIslandBtn.addEventListener("click", async () => {
    await window.auralis.showIsland();
    setStatus("Island opened.");
  });

  els.testApiBtn.addEventListener("click", async () => {
    els.testApiBtn.disabled = true;
    setStatus("Running API health test...");
    try {
      const result = await window.auralis.testApiHealth();
      setStatus(result?.ok ? `API test passed: ${result.message}` : `API test failed: ${result?.message || ""}`);
    } finally {
      els.testApiBtn.disabled = false;
    }
  });

  els.captureHotkeyBtn.addEventListener("click", () => {
    if (state.captureTarget === "hotkey") {
      state.pendingHotkeys.hotkey = "";
      setCaptureTarget("");
      setStatus("Dictation shortcut capture cancelled.");
      return;
    }
    setCaptureTarget("hotkey");
    setStatus("Press your dictation shortcut now.");
  });

  els.captureQuickHotkeyBtn.addEventListener("click", () => {
    if (state.captureTarget === "quickHotkey") {
      state.pendingHotkeys.quickHotkey = "";
      setCaptureTarget("");
      setStatus("Quick mode shortcut capture cancelled.");
      return;
    }
    setCaptureTarget("quickHotkey");
    setStatus("Press your quick mode shortcut now.");
  });

  els.saveHotkeyBtn.addEventListener("click", async () => {
    await savePendingHotkey("hotkey");
  });

  els.saveQuickHotkeyBtn.addEventListener("click", async () => {
    await savePendingHotkey("quickHotkey");
  });

  window.addEventListener("keydown", (event) => {
    if (!state.captureTarget) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    if (event.key === "Escape") {
      if (state.captureTarget === "hotkey") {
        state.pendingHotkeys.hotkey = "";
      } else if (state.captureTarget === "quickHotkey") {
        state.pendingHotkeys.quickHotkey = "";
      }
      setCaptureTarget("");
      setStatus("Shortcut capture cancelled.");
      return;
    }

    const parsed = acceleratorFromEvent(event);
    if (parsed.error) {
      setStatus(parsed.error);
      return;
    }

    state.pendingHotkeys[state.captureTarget] = parsed.accelerator;
    if (state.captureTarget === "hotkey") {
      els.hotkeyPreview.textContent = formatHotkey(parsed.accelerator);
      els.saveHotkeyBtn.disabled = false;
      setStatus(`Captured dictation shortcut ${formatHotkey(parsed.accelerator)}. Click Save.`);
    } else if (state.captureTarget === "quickHotkey") {
      els.quickHotkeyPreview.textContent = formatHotkey(parsed.accelerator);
      els.saveQuickHotkeyBtn.disabled = false;
      setStatus(`Captured quick shortcut ${formatHotkey(parsed.accelerator)}. Click Save.`);
    }
    setCaptureTarget("");
  });

  els.autoPasteToggle.addEventListener("change", async () => {
    const updated = await window.auralis.updateConfig({ autoPaste: els.autoPasteToggle.checked });
    applyConfig(updated);
    setStatus("Auto paste updated.");
  });

  els.polishToggle.addEventListener("change", async () => {
    const updated = await window.auralis.updateConfig({ polishText: els.polishToggle.checked });
    applyConfig(updated);
    setStatus("Polish grammar setting updated.");
  });

  els.languageSelect.addEventListener("change", async () => {
    const updated = await window.auralis.updateConfig({ outputLanguage: els.languageSelect.value });
    applyConfig(updated);
    setStatus(`Output language set to ${updated.outputLanguage}.`);
  });

  els.saveApiKeyBtn.addEventListener("click", async () => {
    const key = els.apiKeyInput.value.trim();
    if (!key) {
      setStatus("Paste a Gemini API key, then click Save API Key.");
      return;
    }

    els.saveApiKeyBtn.disabled = true;
    els.clearApiKeyBtn.disabled = true;
    try {
      const updated = await window.auralis.updateConfig({ geminiApiKey: key });
      applyConfig(updated);
      els.apiKeyInput.value = "";
      setStatus("Gemini API key saved locally. Use Test API to confirm.");
    } finally {
      els.saveApiKeyBtn.disabled = false;
      els.clearApiKeyBtn.disabled = false;
    }
  });

  els.clearApiKeyBtn.addEventListener("click", async () => {
    els.saveApiKeyBtn.disabled = true;
    els.clearApiKeyBtn.disabled = true;
    try {
      const updated = await window.auralis.updateConfig({ geminiApiKey: "" });
      applyConfig(updated);
      els.apiKeyInput.value = "";
      setStatus("Saved Gemini API key cleared.");
    } finally {
      els.saveApiKeyBtn.disabled = false;
      els.clearApiKeyBtn.disabled = false;
    }
  });

  els.saveExtraInstructionsBtn.addEventListener("click", async () => {
    const updated = await window.auralis.updateConfig({
      extraInstructions: els.extraInstructions.value
    });
    applyConfig(updated);
    setStatus("Extra strict instructions saved.");
  });

  els.saveLanguageShortcutsBtn.addEventListener("click", async () => {
    const draft = collectLanguageShortcutDraft();
    const updated = await window.auralis.updateConfig({ languageShortcuts: draft });
    applyConfig(updated);
    setStatus("Language shortcuts saved.");
  });

  window.auralis.onConfigUpdated((nextConfig) => {
    applyConfig(nextConfig);
  });

  window.auralis.onHealthUpdated((nextHealth) => {
    applyHealth(nextHealth);
  });

  window.auralis.onLanguageShortcutApplied((payload) => {
    if (!payload?.language) {
      return;
    }
    setStatus(`Language shortcut applied: ${payload.language} (${formatHotkey(payload.hotkey)})`);
  });
}

async function bootstrap() {
  const [config, languages, health] = await Promise.all([
    window.auralis.getConfig(),
    window.auralis.getLanguages(),
    window.auralis.getHealthStatus()
  ]);
  state.languages = Array.isArray(languages) ? languages : [];
  applyHealth(health);
  renderLanguageSelect();
  applyConfig(config && typeof config === "object" ? config : {});
  registerEvents();
  requestAnimationFrame(() => {
    document.body.classList.add("ready");
  });
  setStatus("Ready.");
}

bootstrap().catch((error) => {
  setStatus(`Startup failed: ${error instanceof Error ? error.message : "Unknown error"}`);
});

const path = require("node:path");
const fs = require("node:fs/promises");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { app, BrowserWindow, clipboard, globalShortcut, ipcMain, screen, session } = require("electron");
const dotenv = require("dotenv");
const { transcribeWithGemini, pingGeminiModel } = require("./gemini-client");
const { captureForegroundWindowHandle, pasteClipboardToWindow } = require("./windows-automation");
const { AUTO_LANGUAGE, LANGUAGE_OPTIONS } = require("./languages");

dotenv.config({ override: true });

const APP_NAME = "Auralis Dictate";
const APP_ICON_PATH = path.join(__dirname, "..", "assets", "app-icon.ico");
const DEFAULT_HOTKEY = "CommandOrControl+Shift+Space";
const DEFAULT_QUICK_HOTKEY = "CommandOrControl+Alt+Space";
const CONTROL_CENTER_HOTKEY = "CommandOrControl+Shift+,";

const OVERLAY_WIDTH = 500;
const OVERLAY_HEIGHT_COMPACT = 102;
const OVERLAY_HEIGHT_EXPANDED = 352;
const MAX_LANGUAGE_SHORTCUTS = 10;
const QUICK_HOLD_MIN_MS = 180;

function createDefaultLanguageShortcuts() {
  return Array.from({ length: MAX_LANGUAGE_SHORTCUTS }, () => ({
    hotkey: "",
    language: AUTO_LANGUAGE
  }));
}

const defaultConfig = {
  hotkey: DEFAULT_HOTKEY,
  quickHotkey: DEFAULT_QUICK_HOTKEY,
  autoPaste: true,
  polishText: true,
  outputLanguage: AUTO_LANGUAGE,
  extraInstructions: "",
  model: process.env.GEMINI_MODEL || "gemini-3.1-flash-lite-preview",
  geminiApiKey: "",
  languageShortcuts: createDefaultLanguageShortcuts()
};

let overlayWindow = null;
let controlCenterWindow = null;
let config = { ...defaultConfig };
let settingsPath = null;
let lastForegroundWindowHandle = null;
let overlayMode = "compact";
let quickHoldWatcherProcess = null;
let quickSessionId = 0;
let quickSession = null;
let quickSessionFallbackToPressTwice = false;
let runtimeHotkeyWarnings = [];
let runtimeEffectiveHotkeys = {
  hotkey: defaultConfig.hotkey,
  quickHotkey: defaultConfig.quickHotkey
};

function resolveGeminiApiKey() {
  const localKey = typeof config?.geminiApiKey === "string" ? config.geminiApiKey.trim() : "";
  if (localKey) {
    return {
      key: localKey,
      source: "control-center"
    };
  }

  return {
    key: "",
    source: "missing"
  };
}

const initialApiKey = resolveGeminiApiKey();
let healthState = {
  shortcuts: {
    hotkey: {
      requested: defaultConfig.hotkey,
      effective: defaultConfig.hotkey,
      registered: false,
      message: "Not registered yet."
    },
    quickHotkey: {
      requested: defaultConfig.quickHotkey,
      effective: defaultConfig.quickHotkey,
      registered: false,
      message: "Not registered yet."
    },
    controlCenter: {
      requested: CONTROL_CENTER_HOTKEY,
      effective: CONTROL_CENTER_HOTKEY,
      registered: false,
      message: "Not registered yet."
    },
    languageShortcuts: []
  },
  quickEngine: {
    state: "idle",
    lastHoldDurationMs: 0,
    minHoldDurationMs: QUICK_HOLD_MIN_MS,
    degraded: false,
    lastMessage: "Idle."
  },
  microphone: {
    state: "unknown",
    lastError: ""
  },
  api: {
    keyPresent: Boolean(initialApiKey.key),
    keySource: initialApiKey.source,
    model: defaultConfig.model,
    lastPingAt: "",
    lastPingOk: null,
    lastPingMessage: "Not tested yet."
  },
  paste: {
    lastAttemptAt: "",
    lastSuccess: null,
    lastError: ""
  }
};

function isObject(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function sanitizeLanguageShortcutEntry(entry) {
  if (!isObject(entry)) {
    return { hotkey: "", language: AUTO_LANGUAGE };
  }

  const hotkey = typeof entry.hotkey === "string" ? entry.hotkey.trim() : "";
  const language =
    typeof entry.language === "string" && LANGUAGE_OPTIONS.includes(entry.language)
      ? entry.language
      : AUTO_LANGUAGE;

  return { hotkey, language };
}

function sanitizeLanguageShortcuts(shortcuts) {
  const incoming = Array.isArray(shortcuts) ? shortcuts.slice(0, MAX_LANGUAGE_SHORTCUTS) : [];
  const normalized = incoming.map(sanitizeLanguageShortcutEntry);

  while (normalized.length < MAX_LANGUAGE_SHORTCUTS) {
    normalized.push({ hotkey: "", language: AUTO_LANGUAGE });
  }

  return normalized;
}

function normalizeConfigObject(input) {
  const merged = isObject(input) ? { ...defaultConfig, ...input } : { ...defaultConfig };
  merged.languageShortcuts = sanitizeLanguageShortcuts(merged.languageShortcuts);
  merged.outputLanguage = LANGUAGE_OPTIONS.includes(merged.outputLanguage) ? merged.outputLanguage : AUTO_LANGUAGE;
  merged.hotkey = typeof merged.hotkey === "string" ? merged.hotkey.trim() : DEFAULT_HOTKEY;
  merged.quickHotkey = typeof merged.quickHotkey === "string" ? merged.quickHotkey.trim() : DEFAULT_QUICK_HOTKEY;
  merged.extraInstructions =
    typeof merged.extraInstructions === "string" ? merged.extraInstructions.trim() : "";
  merged.model = typeof merged.model === "string" && merged.model.trim() ? merged.model.trim() : defaultConfig.model;
  if (/^gemini-2\.5/i.test(merged.model)) {
    merged.model = defaultConfig.model;
  }
  merged.geminiApiKey = typeof merged.geminiApiKey === "string" ? merged.geminiApiKey.trim() : "";

  if (!merged.hotkey) {
    merged.hotkey = DEFAULT_HOTKEY;
  }
  if (!merged.quickHotkey) {
    merged.quickHotkey = DEFAULT_QUICK_HOTKEY;
  }

  return merged;
}

function toPublicConfig() {
  const { geminiApiKey: _geminiApiKey, ...publicConfig } = config;
  return {
    ...publicConfig,
    controlCenterHotkey: CONTROL_CENTER_HOTKEY,
    hotkeyWarnings: [...runtimeHotkeyWarnings],
    effectiveHotkeys: { ...runtimeEffectiveHotkeys }
  };
}

function toHealthSnapshot() {
  return {
    shortcuts: {
      hotkey: { ...healthState.shortcuts.hotkey },
      quickHotkey: { ...healthState.shortcuts.quickHotkey },
      controlCenter: { ...healthState.shortcuts.controlCenter },
      languageShortcuts: healthState.shortcuts.languageShortcuts.map((entry) => ({ ...entry }))
    },
    quickEngine: { ...healthState.quickEngine },
    microphone: { ...healthState.microphone },
    api: { ...healthState.api },
    paste: { ...healthState.paste },
    hotkeyWarnings: [...runtimeHotkeyWarnings],
    effectiveHotkeys: { ...runtimeEffectiveHotkeys }
  };
}

function emitHealthUpdated() {
  const snapshot = toHealthSnapshot();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send("health:updated", snapshot);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("health:updated", snapshot);
  }
}

function updateQuickEngineState(nextState, patch = {}) {
  healthState.quickEngine = {
    ...healthState.quickEngine,
    state: nextState,
    ...patch
  };
  emitHealthUpdated();
}

function updateMicrophoneHealth(nextState, lastError = "") {
  healthState.microphone = {
    state: nextState,
    lastError: lastError || ""
  };
  emitHealthUpdated();
}

function updateApiHealth(patch = {}) {
  const auth = resolveGeminiApiKey();
  healthState.api = {
    ...healthState.api,
    keyPresent: Boolean(auth.key),
    keySource: auth.source,
    model: config?.model || defaultConfig.model,
    ...patch
  };
  emitHealthUpdated();
}

function updatePasteHealth(lastSuccess, lastError = "") {
  healthState.paste = {
    ...healthState.paste,
    lastAttemptAt: new Date().toISOString(),
    lastSuccess,
    lastError: lastError || ""
  };
  emitHealthUpdated();
}

function updateShortcutHealth(snapshot, warnings, effective) {
  healthState.shortcuts = snapshot;
  runtimeHotkeyWarnings = warnings;
  runtimeEffectiveHotkeys = {
    hotkey: effective.hotkey || "",
    quickHotkey: effective.quickHotkey || ""
  };
  emitHealthUpdated();
}

async function loadConfig() {
  settingsPath = path.join(app.getPath("userData"), "settings.json");

  try {
    const raw = await fs.readFile(settingsPath, "utf8");
    const parsed = JSON.parse(raw);
    const normalized = normalizeConfigObject(parsed);
    config = normalized;
    if (JSON.stringify(parsed) !== JSON.stringify(normalized)) {
      await fs.writeFile(settingsPath, JSON.stringify(normalized, null, 2), "utf8");
    }
  } catch {
    config = normalizeConfigObject({});
  }
}

async function saveConfig() {
  if (!settingsPath) {
    return;
  }
  await fs.writeFile(settingsPath, JSON.stringify(config, null, 2), "utf8");
}

function emitConfigUpdated() {
  const snapshot = toPublicConfig();

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send("config:updated", snapshot);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("config:updated", snapshot);
  }
}

function emitLanguageShortcutApplied(language, hotkey) {
  const payload = { language, hotkey };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send("language:shortcut-applied", payload);
  }
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    controlCenterWindow.webContents.send("language:shortcut-applied", payload);
  }
}

function tokenToWindowsVirtualKeys(token) {
  const normalized = String(token || "").trim().toLowerCase();
  const keyMap = {
    commandorcontrol: [0x11],
    control: [0x11],
    ctrl: [0x11],
    alt: [0x12],
    shift: [0x10],
    super: [0x5b, 0x5c],
    meta: [0x5b, 0x5c],
    command: [0x5b, 0x5c],
    space: [0x20],
    tab: [0x09],
    enter: [0x0d],
    esc: [0x1b],
    escape: [0x1b],
    up: [0x26],
    down: [0x28],
    left: [0x25],
    right: [0x27],
    home: [0x24],
    end: [0x23],
    pageup: [0x21],
    pagedown: [0x22],
    comma: [0xbc],
    period: [0xbe],
    minus: [0xbd],
    plus: [0xbb],
    equal: [0xbb],
    semicolon: [0xba],
    slash: [0xbf],
    backslash: [0xdc],
    quote: [0xde],
    backquote: [0xc0]
  };

  if (keyMap[normalized]) {
    return keyMap[normalized];
  }

  if (/^[a-z]$/i.test(normalized)) {
    return [normalized.toUpperCase().charCodeAt(0)];
  }

  if (/^[0-9]$/.test(normalized)) {
    return [0x30 + Number.parseInt(normalized, 10)];
  }

  const fMatch = normalized.match(/^f([1-9]|1[0-9]|2[0-4])$/);
  if (fMatch) {
    return [0x6f + Number.parseInt(fMatch[1], 10)];
  }

  return [];
}

function acceleratorToWindowsVirtualKeys(accelerator) {
  const tokens = String(accelerator || "")
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);

  const codes = new Set();
  tokens.forEach((token) => {
    tokenToWindowsVirtualKeys(token).forEach((code) => codes.add(code));
  });
  return [...codes];
}

function acceleratorTokens(accelerator) {
  return String(accelerator || "")
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean);
}

function isSpaceOnlyShortcut(accelerator) {
  const tokens = acceleratorTokens(accelerator);
  return tokens.length === 1 && tokens[0].toLowerCase() === "space";
}

function isRiskyShortcut(accelerator) {
  return acceleratorTokens(accelerator).length <= 2;
}

function stopQuickHoldWatcher(options = {}) {
  const abortSession = options.abortSession !== false;

  if (abortSession && quickSession) {
    quickSession.aborted = true;
  }

  if (quickHoldWatcherProcess) {
    try {
      quickHoldWatcherProcess.kill();
    } catch {
      // No-op.
    }
    quickHoldWatcherProcess = null;
  }

  if (abortSession) {
    quickSession = null;
    quickSessionFallbackToPressTwice = false;
    updateQuickEngineState("idle", {
      degraded: false,
      lastMessage: "Idle."
    });
  }
}

function startQuickHoldReleaseWatcher(accelerator, sessionId) {
  if (process.platform !== "win32") {
    return false;
  }
  if (quickHoldWatcherProcess || !quickSession || quickSession.id !== sessionId) {
    return false;
  }

  const keyCodes = acceleratorToWindowsVirtualKeys(accelerator);
  if (!keyCodes.length) {
    return false;
  }

  const script = `
$codes = @(${keyCodes.join(",")})
if (-not $codes -or $codes.Count -eq 0) { exit 2 }
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WinApi {
  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);
}
"@
function Test-Down([int]$vk) {
  return (([WinApi]::GetAsyncKeyState($vk) -band 0x8000) -ne 0)
}
while ($true) {
  $anyDown = $false
  foreach ($vk in $codes) {
    if (Test-Down $vk) { $anyDown = $true; break }
  }
  if (-not $anyDown) { exit 0 }
  Start-Sleep -Milliseconds 18
}
exit 3
`;
  const encodedScript = Buffer.from(script, "utf16le").toString("base64");

  quickHoldWatcherProcess = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      encodedScript
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore"]
    }
  );

  quickHoldWatcherProcess.once("exit", (code, signal) => {
    quickHoldWatcherProcess = null;

    if (!quickSession || quickSession.id !== sessionId) {
      return;
    }

    if (quickSession.aborted) {
      quickSession = null;
      quickSessionFallbackToPressTwice = false;
      updateQuickEngineState("idle", {
        degraded: false,
        lastMessage: "Idle."
      });
      return;
    }

    const holdDurationMs = Math.max(0, Date.now() - quickSession.startedAt);
    const processExitedCleanly = code === 0 && !signal;

    if (!processExitedCleanly) {
      quickSessionFallbackToPressTwice = true;
      updateQuickEngineState("armed", {
        lastHoldDurationMs: holdDurationMs,
        degraded: true,
        lastMessage: "Quick hold watcher degraded. Press shortcut again to stop this recording."
      });
      return;
    }

    if (!overlayWindow || overlayWindow.isDestroyed()) {
      quickSession = null;
      quickSessionFallbackToPressTwice = false;
      updateQuickEngineState("idle", {
        lastHoldDurationMs: holdDurationMs,
        degraded: false,
        lastMessage: "Overlay unavailable."
      });
      return;
    }

    if (holdDurationMs < QUICK_HOLD_MIN_MS) {
      quickSession = null;
      quickSessionFallbackToPressTwice = false;
      updateQuickEngineState("cancelled", {
        lastHoldDurationMs: holdDurationMs,
        degraded: false,
        lastMessage: `Quick hold cancelled (${holdDurationMs} ms).`
      });
      overlayWindow.webContents.send("dictation:quick-hold-cancelled");
      return;
    }

    quickSession = null;
    quickSessionFallbackToPressTwice = false;
    updateQuickEngineState("released", {
      lastHoldDurationMs: holdDurationMs,
      degraded: false,
      lastMessage: `Quick hold released after ${holdDurationMs} ms.`
    });
    overlayWindow.webContents.send("dictation:quick-hold-released");
  });

  return true;
}

function configurePermissions() {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === "media" || permission === "audioCapture") {
      callback(true);
      return;
    }
    callback(false);
  });
}

function positionOverlayWindow(height) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  const display = screen.getPrimaryDisplay().workAreaSize;
  const x = Math.round((display.width - OVERLAY_WIDTH) / 2);
  const y = Math.max(8, display.height - height - 24);
  overlayWindow.setBounds({ x, y, width: OVERLAY_WIDTH, height }, false);
}

function setOverlayMode(mode) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  overlayMode = mode === "expanded" ? "expanded" : "compact";
  const nextHeight = overlayMode === "expanded" ? OVERLAY_HEIGHT_EXPANDED : OVERLAY_HEIGHT_COMPACT;
  overlayWindow.setSize(OVERLAY_WIDTH, nextHeight, true);
  positionOverlayWindow(nextHeight);
}

function createOverlayWindow() {
  overlayWindow = new BrowserWindow({
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT_COMPACT,
    icon: APP_ICON_PATH,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: true,
    autoHideMenuBar: true,
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  positionOverlayWindow(OVERLAY_HEIGHT_COMPACT);
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setAlwaysOnTop(true, "screen-saver");
  overlayWindow.loadFile(path.join(__dirname, "..", "ui", "overlay.html"));

  overlayWindow.on("closed", () => {
    stopQuickHoldWatcher();
    overlayWindow = null;
  });
}

function createControlCenterWindow(showOnReady = false) {
  if (controlCenterWindow && !controlCenterWindow.isDestroyed()) {
    if (showOnReady) {
      controlCenterWindow.show();
      controlCenterWindow.focus();
    }
    return controlCenterWindow;
  }

  controlCenterWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 960,
    minHeight: 680,
    icon: APP_ICON_PATH,
    show: false,
    title: "Auralis Control Center",
    autoHideMenuBar: true,
    backgroundColor: "#f7efe8",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  controlCenterWindow.loadFile(path.join(__dirname, "..", "ui", "control-center.html"));
  controlCenterWindow.once("ready-to-show", () => {
    if (showOnReady) {
      controlCenterWindow.show();
      controlCenterWindow.focus();
    }
  });

  controlCenterWindow.on("closed", () => {
    controlCenterWindow = null;
  });

  return controlCenterWindow;
}

function openControlCenterWindow() {
  const window = createControlCenterWindow(true);
  if (window && !window.isDestroyed()) {
    window.show();
    window.focus();
  }
}

function hideOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }
  stopQuickHoldWatcher();
  overlayWindow.hide();
  setOverlayMode("compact");
}

function showOverlayWindow(focus = true) {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }
  setOverlayMode("compact");
  if (focus) {
    overlayWindow.show();
    overlayWindow.focus();
    return;
  }
  if (typeof overlayWindow.showInactive === "function") {
    overlayWindow.showInactive();
  } else {
    overlayWindow.show();
  }
}

async function handleDictationHotkey() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  if (overlayWindow.isVisible()) {
    overlayWindow.webContents.send("dictation:hotkey-pressed");
    return;
  }

  lastForegroundWindowHandle = await captureForegroundWindowHandle();
  showOverlayWindow();
  overlayWindow.webContents.send("dictation:start-recording");
}

async function handleQuickHotkey() {
  if (!overlayWindow || overlayWindow.isDestroyed()) {
    return;
  }

  if (overlayWindow.isVisible() && quickSession && quickHoldWatcherProcess) {
    return;
  }

  if (overlayWindow.isVisible()) {
    if (!quickSession || quickSessionFallbackToPressTwice) {
      overlayWindow.webContents.send("dictation:quick-hotkey-pressed");
    }
    return;
  }

  stopQuickHoldWatcher();
  lastForegroundWindowHandle = await captureForegroundWindowHandle();
  showOverlayWindow(false);

  quickSessionId += 1;
  quickSession = {
    id: quickSessionId,
    startedAt: Date.now(),
    accelerator: config.quickHotkey,
    aborted: false
  };
  quickSessionFallbackToPressTwice = process.platform !== "win32";
  updateQuickEngineState("armed", {
    lastHoldDurationMs: 0,
    degraded: false,
    lastMessage: "Quick hold armed."
  });

  overlayWindow.webContents.send("dictation:quick-start-recording");

  if (process.platform === "win32") {
    const watching = startQuickHoldReleaseWatcher(config.quickHotkey, quickSession.id);
    if (!watching) {
      quickSessionFallbackToPressTwice = true;
      updateQuickEngineState("armed", {
        degraded: true,
        lastMessage: "Quick hold watcher unavailable. Press shortcut again to stop and process."
      });
    }
    return;
  }
}

async function handleLanguageShortcut(language, hotkey) {
  if (!LANGUAGE_OPTIONS.includes(language)) {
    return;
  }

  config.outputLanguage = language;
  await saveConfig();
  emitConfigUpdated();
  emitLanguageShortcutApplied(language, hotkey);
}

function registerAcceleratorSafe(accelerator, handler, used) {
  const value = typeof accelerator === "string" ? accelerator.trim() : "";
  if (!value) {
    return { ok: false, reason: "empty" };
  }

  if (isSpaceOnlyShortcut(value)) {
    return { ok: false, reason: "space-only" };
  }

  const dedupeKey = value.toLowerCase();
  if (used.has(dedupeKey)) {
    return { ok: false, reason: "duplicate" };
  }

  try {
    const ok = globalShortcut.register(value, handler);
    if (ok) {
      used.add(dedupeKey);
      return { ok: true, reason: "" };
    }
    return { ok: false, reason: "unavailable" };
  } catch (error) {
    return {
      ok: false,
      reason: error instanceof Error && error.message ? error.message : "invalid"
    };
  }
}

function describeShortcutFailure(reason) {
  if (!reason) {
    return "Unknown registration error.";
  }
  if (reason === "empty") {
    return "Shortcut is empty.";
  }
  if (reason === "space-only") {
    return "Space alone is not allowed.";
  }
  if (reason === "duplicate") {
    return "Already used by another active shortcut.";
  }
  if (reason === "unavailable") {
    return "Shortcut is unavailable or reserved by the OS/app.";
  }
  return reason;
}

function registerPrimaryShortcut(options) {
  const {
    label,
    requested,
    fallback,
    handler,
    used,
    warnings
  } = options;

  const requestedValue = typeof requested === "string" ? requested.trim() : "";
  let effective = "";
  let registered = false;
  let message = "";

  const requestedResult = registerAcceleratorSafe(requestedValue, handler, used);
  if (requestedResult.ok) {
    effective = requestedValue;
    registered = true;
    message = "Registered requested shortcut.";
  } else {
    const requestedError = describeShortcutFailure(requestedResult.reason);
    const fallbackValue = typeof fallback === "string" ? fallback.trim() : "";
    const fallbackResult = registerAcceleratorSafe(fallbackValue, handler, used);

    if (fallbackResult.ok) {
      effective = fallbackValue;
      registered = true;
      message = `Requested shortcut failed (${requestedError}). Running with fallback ${fallbackValue}.`;
      warnings.push(
        `${label} shortcut ${requestedValue || "(empty)"} failed (${requestedError}). ` +
          `Runtime fallback: ${fallbackValue}.`
      );
    } else {
      const fallbackError = describeShortcutFailure(fallbackResult.reason);
      message =
        `Requested shortcut failed (${requestedError}). ` +
        `Fallback ${fallbackValue || "(empty)"} also failed (${fallbackError}).`;
      warnings.push(
        `${label} shortcut failed and fallback could not be registered. ` +
          `Requested: ${requestedValue || "(empty)"}.`
      );
    }
  }

  if (requestedValue && isRiskyShortcut(requestedValue)) {
    warnings.push(
      `${label} shortcut ${requestedValue} uses two keys and may conflict with OS or app shortcuts.`
    );
  }

  return {
    requested: requestedValue,
    effective,
    registered,
    message
  };
}

function registerShortcuts() {
  stopQuickHoldWatcher();
  globalShortcut.unregisterAll();
  const used = new Set();
  const warnings = [];
  const shortcutSnapshot = {
    hotkey: {
      requested: config.hotkey,
      effective: "",
      registered: false,
      message: "Not registered yet."
    },
    quickHotkey: {
      requested: config.quickHotkey,
      effective: "",
      registered: false,
      message: "Not registered yet."
    },
    controlCenter: {
      requested: CONTROL_CENTER_HOTKEY,
      effective: "",
      registered: false,
      message: "Not registered yet."
    },
    languageShortcuts: []
  };

  const controlCenterResult = registerAcceleratorSafe(CONTROL_CENTER_HOTKEY, () => openControlCenterWindow(), used);
  shortcutSnapshot.controlCenter = {
    requested: CONTROL_CENTER_HOTKEY,
    effective: controlCenterResult.ok ? CONTROL_CENTER_HOTKEY : "",
    registered: controlCenterResult.ok,
    message: controlCenterResult.ok
      ? "Registered."
      : describeShortcutFailure(controlCenterResult.reason)
  };
  if (!controlCenterResult.ok) {
    warnings.push(`Control Center shortcut failed: ${describeShortcutFailure(controlCenterResult.reason)}`);
  }

  const mainRegistration = registerPrimaryShortcut({
    label: "Dictation",
    requested: config.hotkey || DEFAULT_HOTKEY,
    fallback: DEFAULT_HOTKEY,
    handler: () => void handleDictationHotkey(),
    used,
    warnings
  });
  shortcutSnapshot.hotkey = mainRegistration;

  const quickRegistration = registerPrimaryShortcut({
    label: "Quick mode",
    requested: config.quickHotkey || DEFAULT_QUICK_HOTKEY,
    fallback: DEFAULT_QUICK_HOTKEY,
    handler: () => void handleQuickHotkey(),
    used,
    warnings
  });
  shortcutSnapshot.quickHotkey = quickRegistration;

  const normalizedShortcuts = sanitizeLanguageShortcuts(config.languageShortcuts);
  const languageStatus = normalizedShortcuts.map((item, index) => {
    const entry = sanitizeLanguageShortcutEntry(item);
    if (!entry.hotkey) {
      return {
        index: index + 1,
        hotkey: "",
        language: entry.language,
        registered: false,
        message: "Not set."
      };
    }

    const registration = registerAcceleratorSafe(entry.hotkey, () => {
      void handleLanguageShortcut(entry.language, entry.hotkey);
    }, used);

    if (!registration.ok) {
      const reason = describeShortcutFailure(registration.reason);
      warnings.push(`Language shortcut slot ${index + 1} failed (${entry.hotkey}): ${reason}`);
      return {
        index: index + 1,
        hotkey: entry.hotkey,
        language: entry.language,
        registered: false,
        message: reason
      };
    }

    if (isRiskyShortcut(entry.hotkey)) {
      warnings.push(
        `Language shortcut slot ${index + 1} (${entry.hotkey}) uses two keys and may conflict with OS shortcuts.`
      );
    }

    return {
      index: index + 1,
      hotkey: entry.hotkey,
      language: entry.language,
      registered: true,
      message: "Registered."
    };
  });

  shortcutSnapshot.languageShortcuts = languageStatus;

  const dedupedWarnings = [...new Set(warnings)];
  updateShortcutHealth(shortcutSnapshot, dedupedWarnings, {
    hotkey: mainRegistration.effective,
    quickHotkey: quickRegistration.effective
  });
  emitConfigUpdated();
}

function normalizeConfigPatch(patch) {
  if (!isObject(patch)) {
    return {};
  }

  const next = {};

  if (typeof patch.hotkey === "string" && patch.hotkey.trim()) {
    next.hotkey = patch.hotkey.trim();
  }
  if (typeof patch.quickHotkey === "string" && patch.quickHotkey.trim()) {
    next.quickHotkey = patch.quickHotkey.trim();
  }
  if (typeof patch.autoPaste === "boolean") {
    next.autoPaste = patch.autoPaste;
  }
  if (typeof patch.polishText === "boolean") {
    next.polishText = patch.polishText;
  }
  if (typeof patch.model === "string" && patch.model.trim()) {
    next.model = patch.model.trim();
  }
  if (typeof patch.outputLanguage === "string" && LANGUAGE_OPTIONS.includes(patch.outputLanguage)) {
    next.outputLanguage = patch.outputLanguage;
  }
  if (typeof patch.extraInstructions === "string") {
    next.extraInstructions = patch.extraInstructions.trim();
  }
  if (
    Object.prototype.hasOwnProperty.call(patch, "geminiApiKey") &&
    typeof patch.geminiApiKey === "string"
  ) {
    next.geminiApiKey = patch.geminiApiKey.trim();
  }
  if (Array.isArray(patch.languageShortcuts)) {
    next.languageShortcuts = sanitizeLanguageShortcuts(patch.languageShortcuts);
  }

  return next;
}

function registerIpc() {
  ipcMain.handle("app:get-config", () => toPublicConfig());

  ipcMain.handle("app:get-languages", () => [...LANGUAGE_OPTIONS]);

  ipcMain.handle("health:get-status", () => toHealthSnapshot());

  ipcMain.handle("health:test-api", async () => {
    const pingAt = new Date().toISOString();
    try {
      const auth = resolveGeminiApiKey();
      const result = await pingGeminiModel(config.model, auth.key);
      const message = `API reachable. Model: ${result.resolvedName}.`;
      updateApiHealth({
        lastPingAt: pingAt,
        lastPingOk: true,
        lastPingMessage: message
      });
      return { ok: true, message };
    } catch (error) {
      const message = error instanceof Error ? error.message : "API ping failed.";
      updateApiHealth({
        lastPingAt: pingAt,
        lastPingOk: false,
        lastPingMessage: message
      });
      return { ok: false, message };
    }
  });

  ipcMain.handle("health:report-mic", (_event, payload) => {
    const requestedState = payload?.state;
    if (requestedState === "granted") {
      updateMicrophoneHealth("granted", "");
      return { ok: true };
    }

    const errorMessage =
      typeof payload?.error === "string" && payload.error.trim()
        ? payload.error.trim()
        : "Microphone permission denied or unavailable.";
    updateMicrophoneHealth("denied", errorMessage);
    return { ok: true };
  });

  ipcMain.handle("app:open-control-center", () => {
    openControlCenterWindow();
    return { ok: true };
  });

  ipcMain.handle("app:update-config", async (_event, patch) => {
    const next = normalizeConfigPatch(patch);
    config = normalizeConfigObject({ ...config, ...next });

    const needShortcutRefresh =
      Object.prototype.hasOwnProperty.call(next, "hotkey") ||
      Object.prototype.hasOwnProperty.call(next, "quickHotkey") ||
      Object.prototype.hasOwnProperty.call(next, "languageShortcuts");

    if (needShortcutRefresh) {
      registerShortcuts();
    }

    updateApiHealth();
    await saveConfig();
    emitConfigUpdated();
    return toPublicConfig();
  });

  ipcMain.handle("overlay:set-mode", (_event, mode) => {
    setOverlayMode(mode);
    return { mode: overlayMode };
  });

  ipcMain.handle("dictation:show", async () => {
    showOverlayWindow();
    return { ok: true };
  });

  ipcMain.handle("dictation:transcribe", async (_event, payload) => {
    const auth = resolveGeminiApiKey();
    const transcript = await transcribeWithGemini({
      audioBase64: payload?.audioBase64,
      mimeType: payload?.mimeType,
      polishText: payload?.polishText ?? config.polishText,
      outputLanguage: payload?.outputLanguage ?? config.outputLanguage,
      extraInstructions: payload?.extraInstructions ?? config.extraInstructions,
      model: payload?.model || config.model,
      apiKey: auth.key
    });

    return { text: transcript };
  });

  ipcMain.handle("dictation:commit", async (_event, payload) => {
    const text = typeof payload?.text === "string" ? payload.text : "";
    const shouldAutoPaste = payload?.autoPaste ?? config.autoPaste;

    if (!text.trim()) {
      return { pasted: false };
    }

    clipboard.writeText(text);
    hideOverlayWindow();

    if (!shouldAutoPaste) {
      updatePasteHealth(false, "Auto paste disabled for this commit.");
      return { pasted: false };
    }

    try {
      const pasted = await pasteClipboardToWindow(lastForegroundWindowHandle);
      if (!pasted) {
        updatePasteHealth(false, "Paste target was unavailable or Ctrl+V failed.");
      } else {
        updatePasteHealth(true, "");
      }
      return { pasted };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Paste path failed.";
      updatePasteHealth(false, message);
      return { pasted: false };
    }
  });

  ipcMain.handle("dictation:cancel", () => {
    hideOverlayWindow();
    return { ok: true };
  });

  ipcMain.on("overlay:hide", () => {
    hideOverlayWindow();
  });
}

async function bootstrap() {
  app.setName(APP_NAME);

  const hasSingleInstanceLock = app.requestSingleInstanceLock();
  if (!hasSingleInstanceLock) {
    app.quit();
    return;
  }

  app.on("second-instance", () => {
    openControlCenterWindow();
  });

  await app.whenReady();
  await loadConfig();
  configurePermissions();
  createOverlayWindow();
  createControlCenterWindow(true);
  registerIpc();
  updateApiHealth();
  registerShortcuts();
  emitConfigUpdated();
  emitHealthUpdated();

  app.on("activate", () => {
    openControlCenterWindow();
  });

  app.on("will-quit", () => {
    stopQuickHoldWatcher();
    globalShortcut.unregisterAll();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      // Keep process alive for global hotkey behavior until explicit quit.
    }
  });
}

bootstrap().catch((error) => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  process.stderr.write(`${APP_NAME} bootstrap failed:${os.EOL}${message}${os.EOL}`);
  app.quit();
});

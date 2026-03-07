const els = {
  dock: document.getElementById("dock"),
  languageToggle: document.getElementById("languageToggle"),
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  hotkeyBadge: document.getElementById("hotkeyBadge"),
  waveform: document.getElementById("waveform"),
  feedbackLine: document.getElementById("feedbackLine"),
  recordBtn: document.getElementById("recordBtn"),
  recordLabel: document.getElementById("recordLabel"),
  processBtn: document.getElementById("processBtn"),
  pasteBtn: document.getElementById("pasteBtn"),
  settingsBtn: document.getElementById("settingsBtn"),
  closeBtn: document.getElementById("closeBtn"),
  selectedLanguage: document.getElementById("selectedLanguage"),
  languageSearch: document.getElementById("languageSearch"),
  languageList: document.getElementById("languageList")
};

const state = {
  phase: "idle",
  quickMode: false,
  panelOpen: false,
  config: {
    hotkey: "CommandOrControl+Shift+Space",
    quickHotkey: "CommandOrControl+Alt+Space",
    autoPaste: true,
    polishText: true,
    outputLanguage: "Auto (No translation)",
    extraInstructions: "",
    model: "gemini-3.1-flash-lite-preview"
  },
  mediaStream: null,
  mediaRecorder: null,
  mediaChunks: [],
  audioBase64: "",
  mimeType: "audio/webm",
  transcript: "",
  waveformBars: [],
  waveformId: null,
  analyser: null,
  audioContext: null,
  languages: []
};

function formatHotkey(hotkey) {
  return (hotkey || "")
    .replace("CommandOrControl", "Ctrl")
    .replace("Super", "Win")
    .replace(/\+/g, " + ");
}

function setFeedback(text) {
  els.feedbackLine.textContent = text;
}

function setStatus(dotClass, label) {
  els.statusDot.className = `status-dot ${dotClass}`;
  els.statusText.textContent = label;
}

function updateActions() {
  const listening = state.phase === "listening";
  const processing = state.phase === "processing";
  const hasAudio = Boolean(state.audioBase64);
  const hasTranscript = Boolean(state.transcript.trim());

  els.recordBtn.dataset.state = listening ? "stop" : "record";
  els.recordBtn.title = listening ? "Stop recording" : "Start recording";
  els.recordLabel.textContent = listening ? "Stop" : "Rec";
  els.recordBtn.disabled = processing;
  els.processBtn.disabled = processing || !hasAudio;
  els.pasteBtn.disabled = processing || !hasTranscript;
}

function setPhase(phase, feedbackMessage) {
  state.phase = phase;
  document.body.dataset.phase = phase;

  if (phase === "idle") {
    setStatus("idle", state.quickMode ? "Quick" : "Ready");
    setFeedback(feedbackMessage || "Press hotkey to start dictation.");
  } else if (phase === "listening") {
    setStatus("listening", state.quickMode ? "Quick Listen" : "Listening");
    setFeedback(
      state.quickMode
        ? "Quick mode: hold shortcut while speaking, release to process and paste."
        : "Speak now. Press hotkey again to stop and auto-process."
    );
  } else if (phase === "captured") {
    setStatus("idle", "Captured");
    setFeedback(state.quickMode ? "Processing quick dictation..." : "Audio captured. Click checkmark to process.");
  } else if (phase === "processing") {
    setStatus("processing", "Processing");
    setFeedback("Transcribing with Gemini 3.1 Flash-Lite...");
  } else if (phase === "complete") {
    setStatus("complete", "Complete");
    setFeedback(feedbackMessage || "Transcript ready.");
  } else if (phase === "error") {
    setStatus("error", "Error");
    setFeedback(feedbackMessage || "Something went wrong.");
  }

  updateActions();
}

function renderHotkeys() {
  els.hotkeyBadge.textContent = `${formatHotkey(state.config.hotkey)} | Q:${formatHotkey(
    state.config.quickHotkey
  )}`;
}

function renderSelectedLanguage() {
  els.selectedLanguage.textContent = state.config.outputLanguage;
}

function setPanelOpen(open) {
  state.panelOpen = Boolean(open);
  document.body.dataset.panelOpen = state.panelOpen ? "true" : "false";
  els.dock.classList.toggle("expanded", state.panelOpen);
  void window.auralis.setOverlayMode(state.panelOpen ? "expanded" : "compact");
  if (state.panelOpen) {
    els.languageSearch.focus();
    els.languageSearch.select();
  } else {
    els.languageSearch.value = "";
    renderLanguageList("");
  }
}

function renderLanguageList(filterText) {
  const query = filterText.trim().toLowerCase();
  const filtered = state.languages.filter((language) => {
    if (!query) {
      return true;
    }
    return language.toLowerCase().includes(query);
  });

  els.languageList.innerHTML = "";
  filtered.forEach((language) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "language-item";
    if (language === state.config.outputLanguage) {
      button.classList.add("active");
    }
    button.textContent = language;
    button.addEventListener("click", async () => {
      state.config.outputLanguage = language;
      renderSelectedLanguage();
      renderLanguageList(els.languageSearch.value);
      await window.auralis.updateConfig({ outputLanguage: language });
      setFeedback(
        language === "Auto (No translation)"
          ? "Language output reset to original speech."
          : `Output language set to ${language}.`
      );
    });
    els.languageList.appendChild(button);
  });
}

function initWaveform() {
  const bars = 34;
  for (let i = 0; i < bars; i += 1) {
    const bar = document.createElement("div");
    bar.className = "wave-bar";
    bar.style.height = `${6 + (i % 3) * 2}px`;
    els.waveform.appendChild(bar);
    state.waveformBars.push(bar);
  }
}

function animateWaveformIdle() {
  let tick = 0;
  cancelAnimationFrame(state.waveformId);

  const loop = () => {
    tick += 0.055;
    state.waveformBars.forEach((bar, index) => {
      const h = 5 + Math.sin(tick + index * 0.34) * 2.8;
      bar.style.height = `${Math.max(4, h)}px`;
    });
    state.waveformId = requestAnimationFrame(loop);
  };

  state.waveformId = requestAnimationFrame(loop);
}

function animateWaveformLive() {
  if (!state.analyser) {
    return;
  }

  const data = new Uint8Array(state.analyser.frequencyBinCount);
  cancelAnimationFrame(state.waveformId);

  const loop = () => {
    state.analyser.getByteFrequencyData(data);
    const chunk = Math.max(1, Math.floor(data.length / state.waveformBars.length));
    state.waveformBars.forEach((bar, index) => {
      let sum = 0;
      for (let i = 0; i < chunk; i += 1) {
        const k = index * chunk + i;
        sum += data[k] || 0;
      }
      const avg = sum / chunk;
      const h = 5 + (avg / 255) * 18;
      bar.style.height = `${Math.max(5, Math.min(24, h))}px`;
    });
    state.waveformId = requestAnimationFrame(loop);
  };

  state.waveformId = requestAnimationFrame(loop);
}

function stopWaveform() {
  if (state.waveformId) {
    cancelAnimationFrame(state.waveformId);
    state.waveformId = null;
  }
  animateWaveformIdle();
}

async function toBase64(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function chooseMimeType() {
  const preferred = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus"
  ];
  for (const type of preferred) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return "";
}

async function releaseAudioResources() {
  if (state.mediaStream) {
    state.mediaStream.getTracks().forEach((track) => track.stop());
    state.mediaStream = null;
  }
  if (state.audioContext) {
    await state.audioContext.close();
    state.audioContext = null;
  }
  state.analyser = null;
}

async function startRecording(quickMode = false) {
  if (state.phase === "listening" || state.phase === "processing") {
    return;
  }

  try {
    state.quickMode = quickMode;
    setPanelOpen(false);
    state.transcript = "";
    state.audioBase64 = "";
    state.mediaChunks = [];

    state.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1
      }
    });
    await window.auralis.reportMicHealth({ state: "granted" }).catch(() => {});

    const audioContext = new AudioContext();
    const source = audioContext.createMediaStreamSource(state.mediaStream);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.66;
    source.connect(analyser);

    state.audioContext = audioContext;
    state.analyser = analyser;

    const mimeType = chooseMimeType();
    state.mimeType = mimeType.includes(";") ? mimeType.split(";")[0] : mimeType || "audio/webm";
    state.mediaRecorder = mimeType
      ? new MediaRecorder(state.mediaStream, { mimeType })
      : new MediaRecorder(state.mediaStream);

    state.mediaRecorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        state.mediaChunks.push(event.data);
      }
    };

    state.mediaRecorder.start();
    animateWaveformLive();
    setPhase("listening");
  } catch (error) {
    state.quickMode = false;
    await window.auralis
      .reportMicHealth({
        state: "denied",
        error: error instanceof Error ? error.message : "Microphone request failed."
      })
      .catch(() => {});
    setPhase("error", `Microphone unavailable: ${error instanceof Error ? error.message : "Unknown error"}`);
  }
}

async function stopRecording(options = {}) {
  if (state.phase !== "listening" || !state.mediaRecorder) {
    return;
  }

  const autoProcess = Boolean(options.autoProcess);
  const forcePaste = Boolean(options.forcePaste);
  const closeAfter = Boolean(options.closeAfter);
  const discard = Boolean(options.discard);

  await new Promise((resolve) => {
    state.mediaRecorder.onstop = resolve;
    state.mediaRecorder.stop();
  });

  await releaseAudioResources();
  stopWaveform();

  if (discard) {
    state.mediaChunks = [];
    state.audioBase64 = "";
    return;
  }

  const blob = new Blob(state.mediaChunks, { type: state.mimeType || "audio/webm" });
  state.audioBase64 = await toBase64(blob);
  setPhase("captured");

  if (autoProcess) {
    await processDictation({ forcePaste, closeAfter });
  }
}

async function processDictation(options = {}) {
  if (!state.audioBase64 || state.phase === "processing") {
    return;
  }

  const forcePaste = Boolean(options.forcePaste);
  const closeAfter = Boolean(options.closeAfter);

  setPhase("processing");
  try {
    const response = await window.auralis.transcribe({
      audioBase64: state.audioBase64,
      mimeType: state.mimeType || "audio/webm",
      polishText: state.config.polishText,
      outputLanguage: state.config.outputLanguage,
      extraInstructions: state.config.extraInstructions,
      model: state.config.model
    });

    state.transcript = typeof response?.text === "string" ? response.text.trim() : "";
    setPhase("complete", state.transcript || "Transcript is empty.");

    const shouldPaste = forcePaste || state.config.autoPaste;
    if (shouldPaste && state.transcript) {
      const result = await window.auralis.commit({ text: state.transcript, autoPaste: true });
      if (!result?.pasted) {
        setPhase("complete", "Transcript copied. Auto paste fallback failed.");
      }
      if (closeAfter) {
        await resetToIdle();
      }
    } else if (closeAfter) {
      await window.auralis.cancel();
      await resetToIdle();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown transcription error";
    setPhase("error", `Transcription failed: ${message}`);
  }
}

async function pasteNow() {
  if (!state.transcript.trim()) {
    return;
  }
  const result = await window.auralis.commit({ text: state.transcript, autoPaste: true });
  if (!result?.pasted) {
    setPhase("complete", "Transcript copied. Could not auto paste into previous app.");
  }
}

async function resetToIdle(feedbackMessage) {
  await releaseAudioResources();
  state.mediaChunks = [];
  state.audioBase64 = "";
  state.transcript = "";
  state.quickMode = false;
  setPanelOpen(false);
  setPhase("idle", feedbackMessage);
}

async function onHotkeyStart() {
  await startRecording(false);
}

async function onHotkeyPressed() {
  if (state.phase === "listening") {
    await stopRecording({ autoProcess: true });
    return;
  }
  if (state.phase === "captured" || state.phase === "complete") {
    await processDictation();
    return;
  }
  await window.auralis.cancel();
  await resetToIdle();
}

async function onQuickHotkeyStart() {
  await startRecording(true);
}

async function onQuickHotkeyPressed() {
  if (state.phase === "listening" && state.quickMode) {
    await stopRecording({ autoProcess: true, forcePaste: true, closeAfter: true });
    return;
  }
  if (state.phase !== "processing") {
    await startRecording(true);
  }
}

async function onQuickHoldReleased() {
  if (state.phase === "listening" && state.quickMode) {
    await stopRecording({ autoProcess: true, forcePaste: true, closeAfter: true });
  }
}

async function onQuickHoldCancelled() {
  if (state.phase === "listening" && state.quickMode) {
    await stopRecording({ discard: true });
  }
  await window.auralis.cancel();
  await resetToIdle("Quick tap ignored. Hold shortcut longer to dictate.");
}

function applyConfig(nextConfig) {
  state.config = { ...state.config, ...nextConfig };
  renderHotkeys();
  renderSelectedLanguage();
  renderLanguageList(els.languageSearch.value);
}

async function initConfig() {
  const [config, languages] = await Promise.all([window.auralis.getConfig(), window.auralis.getLanguages()]);
  state.languages = Array.isArray(languages) ? languages : [];
  applyConfig(config && typeof config === "object" ? config : {});
}

function registerEvents() {
  els.languageToggle.addEventListener("click", () => {
    setPanelOpen(!state.panelOpen);
  });

  els.languageSearch.addEventListener("input", () => {
    renderLanguageList(els.languageSearch.value);
  });

  els.recordBtn.addEventListener("click", async () => {
    if (state.phase === "listening") {
      await stopRecording();
      return;
    }
    await startRecording(false);
  });

  els.processBtn.addEventListener("click", async () => {
    await processDictation();
  });

  els.pasteBtn.addEventListener("click", async () => {
    await pasteNow();
  });

  els.settingsBtn.addEventListener("click", async () => {
    await window.auralis.openControlCenter();
  });

  els.closeBtn.addEventListener("click", async () => {
    await window.auralis.cancel();
    await resetToIdle();
  });

  window.auralis.onHotkeyStart(() => {
    void onHotkeyStart();
  });

  window.auralis.onHotkeyPressed(() => {
    void onHotkeyPressed();
  });

  window.auralis.onQuickHotkeyStart(() => {
    void onQuickHotkeyStart();
  });

  window.auralis.onQuickHotkeyPressed(() => {
    void onQuickHotkeyPressed();
  });

  window.auralis.onQuickHoldReleased(() => {
    void onQuickHoldReleased();
  });

  window.auralis.onQuickHoldCancelled(() => {
    void onQuickHoldCancelled();
  });

  window.auralis.onLanguageShortcutApplied((payload) => {
    if (payload?.language) {
      setFeedback(`Language shortcut applied: ${payload.language}`);
    }
  });

  window.auralis.onConfigUpdated((nextConfig) => {
    applyConfig(nextConfig);
  });
}

async function bootstrap() {
  initWaveform();
  animateWaveformIdle();
  registerEvents();
  await initConfig();
  document.body.dataset.phase = "idle";
  document.body.dataset.panelOpen = "false";
  requestAnimationFrame(() => {
    document.body.classList.add("ready");
  });
  setPhase("idle");
}

bootstrap().catch((error) => {
  setPhase("error", `Startup failed: ${error instanceof Error ? error.message : "Unknown error"}`);
});

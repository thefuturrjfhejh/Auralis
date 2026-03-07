const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

const GET_FOREGROUND_WINDOW_SCRIPT = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WinApi {
  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();
}
"@
$hWnd = [WinApi]::GetForegroundWindow()
if ($hWnd -eq [IntPtr]::Zero) { "" } else { $hWnd.ToInt64() }
`;

const PASTE_TO_WINDOW_SCRIPT = `
param([string]$WindowHandle)
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class WinApi {
  [DllImport("user32.dll")]
  public static extern bool SetForegroundWindow(IntPtr hWnd);
}
"@
if ($WindowHandle) {
  $hWnd = [IntPtr]::new([Int64]$WindowHandle)
  [WinApi]::SetForegroundWindow($hWnd) | Out-Null
  Start-Sleep -Milliseconds 120
}
$shell = New-Object -ComObject WScript.Shell
$shell.SendKeys('^v')
`;

async function runPowerShell(script, args = []) {
  const psArgs = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    script,
    ...args
  ];

  const { stdout } = await execFileAsync("powershell.exe", psArgs, {
    windowsHide: true,
    timeout: 6000,
    maxBuffer: 1024 * 1024
  });

  return stdout.trim();
}

async function captureForegroundWindowHandle() {
  if (process.platform !== "win32") {
    return null;
  }

  try {
    const value = await runPowerShell(GET_FOREGROUND_WINDOW_SCRIPT);
    if (!value) {
      return null;
    }
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? null : parsed;
  } catch {
    return null;
  }
}

async function pasteClipboardToWindow(windowHandle) {
  if (process.platform !== "win32") {
    return false;
  }

  try {
    const handleArg = windowHandle ? String(windowHandle) : "";
    await runPowerShell(PASTE_TO_WINDOW_SCRIPT, [handleArg]);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  captureForegroundWindowHandle,
  pasteClipboardToWindow
};

"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var vscode = __toESM(require("vscode"));
var import_child_process = require("child_process");
var pollingTimer;
var statusBarItem;
var isEnabled = true;
var lastBrightnessValue = null;
var outputChannel;
function readAmbientBrightness() {
  return new Promise((resolve) => {
    (0, import_child_process.exec)(
      'ioreg -l -w0 | grep "AmbientBrightness" | head -1',
      { timeout: 5e3 },
      (error, stdout) => {
        if (error) {
          outputChannel.appendLine(`[ERROR] ioreg failed: ${error.message}`);
          resolve(null);
          return;
        }
        const match = stdout.match(/"AmbientBrightness"\s*=\s*(\d+)/);
        if (match && match[1]) {
          const val = parseInt(match[1], 10);
          outputChannel.appendLine(`[DEBUG] AmbientBrightness = ${val}`);
          resolve(val);
        } else {
          outputChannel.appendLine("[WARN] Could not parse AmbientBrightness from ioreg output");
          resolve(null);
        }
      }
    );
  });
}
function updateStatusBar() {
  const brightnessDisplay = lastBrightnessValue !== null ? lastBrightnessValue.toLocaleString() : "N/A";
  const modeIcon = isEnabled ? "$(eye)" : "$(eye-closed)";
  statusBarItem.text = `${modeIcon} Lux: ${brightnessDisplay}`;
  statusBarItem.tooltip = isEnabled ? `Ambient Theme: Auto (click to disable)
Brightness: ${brightnessDisplay}` : `Ambient Theme: Manual (click to enable)
Brightness: ${brightnessDisplay}`;
}
function stopPolling() {
  if (pollingTimer !== void 0) {
    clearInterval(pollingTimer);
    pollingTimer = void 0;
  }
}
function startPolling() {
  stopPolling();
  if (!isEnabled) {
    return;
  }
  const config = vscode.workspace.getConfiguration("ambientThemeSwitcher");
  const intervalSeconds = config.get("pollingInterval", 30);
  pollingTimer = setInterval(() => {
    readAndApply();
  }, intervalSeconds * 1e3);
}
async function readAndApply() {
  const brightness = await readAmbientBrightness();
  lastBrightnessValue = brightness;
  updateStatusBar();
  if (brightness === null || !isEnabled) {
    return;
  }
  const config = vscode.workspace.getConfiguration("ambientThemeSwitcher");
  const threshold = config.get("threshold", 17e4);
  const lightTheme = config.get("lightTheme", "Default Light Modern");
  const darkTheme = config.get("darkTheme", "Default Dark Modern");
  const targetTheme = brightness >= threshold ? lightTheme : darkTheme;
  const currentTheme = vscode.workspace.getConfiguration("workbench").get("colorTheme");
  if (currentTheme === targetTheme) {
    return;
  }
  outputChannel.appendLine(
    `[INFO] Brightness=${brightness}, threshold=${threshold}, switching to "${targetTheme}"`
  );
  try {
    await vscode.workspace.getConfiguration("workbench").update("colorTheme", targetTheme, vscode.ConfigurationTarget.Global);
  } catch (err) {
    outputChannel.appendLine(`[ERROR] Failed to set theme: ${err}`);
  }
}
function activate(context) {
  outputChannel = vscode.window.createOutputChannel("Ambient Theme Switcher");
  outputChannel.appendLine("[INFO] Ambient Theme Switcher activating...");
  console.log("Ambient Theme Switcher: activating");
  const config = vscode.workspace.getConfiguration("ambientThemeSwitcher");
  isEnabled = config.get("enabled", true);
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = "ambientThemeSwitcher.toggle";
  updateStatusBar();
  statusBarItem.show();
  const toggleCommand = vscode.commands.registerCommand(
    "ambientThemeSwitcher.toggle",
    () => {
      isEnabled = !isEnabled;
      if (isEnabled) {
        startPolling();
        readAndApply();
        vscode.window.showInformationMessage("Ambient Theme Switcher: Auto-switching enabled.");
      } else {
        stopPolling();
        vscode.window.showInformationMessage("Ambient Theme Switcher: Auto-switching disabled.");
      }
      updateStatusBar();
    }
  );
  const checkNowCommand = vscode.commands.registerCommand(
    "ambientThemeSwitcher.checkNow",
    async () => {
      const brightness = await readAmbientBrightness();
      lastBrightnessValue = brightness;
      updateStatusBar();
      if (brightness === null) {
        vscode.window.showWarningMessage(
          "Ambient Theme Switcher: Could not read ambient light sensor. Are you on a MacBook?"
        );
        return;
      }
      const cfg = vscode.workspace.getConfiguration("ambientThemeSwitcher");
      const threshold = cfg.get("threshold", 7e4);
      const themeLabel = brightness >= threshold ? "light" : "dark";
      vscode.window.showInformationMessage(
        `Ambient brightness: ${brightness.toLocaleString()} (threshold: ${threshold.toLocaleString()}). Suggests ${themeLabel} theme.`
      );
      if (isEnabled) {
        await readAndApply();
      }
    }
  );
  const configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration("ambientThemeSwitcher")) {
      return;
    }
    const cfg = vscode.workspace.getConfiguration("ambientThemeSwitcher");
    if (e.affectsConfiguration("ambientThemeSwitcher.enabled")) {
      isEnabled = cfg.get("enabled", true);
      if (isEnabled) {
        startPolling();
        readAndApply();
      } else {
        stopPolling();
      }
      updateStatusBar();
    }
    if (e.affectsConfiguration("ambientThemeSwitcher.pollingInterval")) {
      startPolling();
    }
    if (e.affectsConfiguration("ambientThemeSwitcher.threshold") || e.affectsConfiguration("ambientThemeSwitcher.lightTheme") || e.affectsConfiguration("ambientThemeSwitcher.darkTheme")) {
      readAndApply();
    }
  });
  context.subscriptions.push(
    outputChannel,
    statusBarItem,
    toggleCommand,
    checkNowCommand,
    configListener
  );
  startPolling();
  readAndApply();
  outputChannel.appendLine("[INFO] Ambient Theme Switcher activated successfully.");
  outputChannel.show(true);
  console.log("Ambient Theme Switcher: activated");
}
function deactivate() {
  stopPolling();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
//# sourceMappingURL=extension.js.map

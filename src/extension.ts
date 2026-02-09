import * as vscode from 'vscode';
import { exec } from 'child_process';

let pollingTimer: ReturnType<typeof setInterval> | undefined;
let statusBarItem: vscode.StatusBarItem;
let isEnabled: boolean = true;
let lastBrightnessValue: number | null = null;
let outputChannel: vscode.OutputChannel;

function readAmbientBrightness(): Promise<number | null> {
    return new Promise((resolve) => {
        exec(
            'ioreg -l -w0 | grep "AmbientBrightness" | head -1',
            { timeout: 5000 },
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
                    outputChannel.appendLine('[WARN] Could not parse AmbientBrightness from ioreg output');
                    resolve(null);
                }
            }
        );
    });
}

function updateStatusBar(): void {
    const brightnessDisplay = lastBrightnessValue !== null
        ? lastBrightnessValue.toLocaleString()
        : 'N/A';
    const modeIcon = isEnabled ? '$(eye)' : '$(eye-closed)';
    statusBarItem.text = `${modeIcon} Lux: ${brightnessDisplay}`;
    statusBarItem.tooltip = isEnabled
        ? `Ambient Theme: Auto (click to disable)\nBrightness: ${brightnessDisplay}`
        : `Ambient Theme: Manual (click to enable)\nBrightness: ${brightnessDisplay}`;
}

function stopPolling(): void {
    if (pollingTimer !== undefined) {
        clearInterval(pollingTimer);
        pollingTimer = undefined;
    }
}

function startPolling(): void {
    stopPolling();
    if (!isEnabled) {
        return;
    }
    const config = vscode.workspace.getConfiguration('ambientThemeSwitcher');
    const intervalSeconds = config.get<number>('pollingInterval', 30);
    pollingTimer = setInterval(() => {
        readAndApply();
    }, intervalSeconds * 1000);
}

async function readAndApply(): Promise<void> {
    const brightness = await readAmbientBrightness();
    lastBrightnessValue = brightness;
    updateStatusBar();

    if (brightness === null || !isEnabled) {
        return;
    }

    const config = vscode.workspace.getConfiguration('ambientThemeSwitcher');
    const threshold = config.get<number>('threshold', 170000);
    const lightTheme = config.get<string>('lightTheme', 'Default Light Modern');
    const darkTheme = config.get<string>('darkTheme', 'Default Dark Modern');

    const targetTheme = brightness >= threshold ? lightTheme : darkTheme;

    const currentTheme = vscode.workspace.getConfiguration('workbench').get<string>('colorTheme');
    if (currentTheme === targetTheme) {
        return;
    }

    outputChannel.appendLine(
        `[INFO] Brightness=${brightness}, threshold=${threshold}, switching to "${targetTheme}"`
    );

    try {
        await vscode.workspace
            .getConfiguration('workbench')
            .update('colorTheme', targetTheme, vscode.ConfigurationTarget.Global);
    } catch (err) {
        outputChannel.appendLine(`[ERROR] Failed to set theme: ${err}`);
    }
}

export function activate(context: vscode.ExtensionContext): void {
    outputChannel = vscode.window.createOutputChannel('Ambient Theme Switcher');
    outputChannel.appendLine('[INFO] Ambient Theme Switcher activating...');
    console.log('Ambient Theme Switcher: activating');

    const config = vscode.workspace.getConfiguration('ambientThemeSwitcher');
    isEnabled = config.get<boolean>('enabled', true);

    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'ambientThemeSwitcher.toggle';
    updateStatusBar();
    statusBarItem.show();

    const toggleCommand = vscode.commands.registerCommand(
        'ambientThemeSwitcher.toggle',
        () => {
            isEnabled = !isEnabled;
            if (isEnabled) {
                startPolling();
                readAndApply();
                vscode.window.showInformationMessage('Ambient Theme Switcher: Auto-switching enabled.');
            } else {
                stopPolling();
                vscode.window.showInformationMessage('Ambient Theme Switcher: Auto-switching disabled.');
            }
            updateStatusBar();
        }
    );

    const checkNowCommand = vscode.commands.registerCommand(
        'ambientThemeSwitcher.checkNow',
        async () => {
            const brightness = await readAmbientBrightness();
            lastBrightnessValue = brightness;
            updateStatusBar();

            if (brightness === null) {
                vscode.window.showWarningMessage(
                    'Ambient Theme Switcher: Could not read ambient light sensor. Are you on a MacBook?'
                );
                return;
            }

            const cfg = vscode.workspace.getConfiguration('ambientThemeSwitcher');
            const threshold = cfg.get<number>('threshold', 70000);
            const themeLabel = brightness >= threshold ? 'light' : 'dark';

            vscode.window.showInformationMessage(
                `Ambient brightness: ${brightness.toLocaleString()} (threshold: ${threshold.toLocaleString()}). Suggests ${themeLabel} theme.`
            );

            if (isEnabled) {
                await readAndApply();
            }
        }
    );

    const configListener = vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration('ambientThemeSwitcher')) {
            return;
        }

        const cfg = vscode.workspace.getConfiguration('ambientThemeSwitcher');

        if (e.affectsConfiguration('ambientThemeSwitcher.enabled')) {
            isEnabled = cfg.get<boolean>('enabled', true);
            if (isEnabled) {
                startPolling();
                readAndApply();
            } else {
                stopPolling();
            }
            updateStatusBar();
        }

        if (e.affectsConfiguration('ambientThemeSwitcher.pollingInterval')) {
            startPolling();
        }

        if (
            e.affectsConfiguration('ambientThemeSwitcher.threshold') ||
            e.affectsConfiguration('ambientThemeSwitcher.lightTheme') ||
            e.affectsConfiguration('ambientThemeSwitcher.darkTheme')
        ) {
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

    outputChannel.appendLine('[INFO] Ambient Theme Switcher activated successfully.');
    outputChannel.show(true);
    console.log('Ambient Theme Switcher: activated');
}

export function deactivate(): void {
    stopPolling();
}

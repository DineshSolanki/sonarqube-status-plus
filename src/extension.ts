import * as vscode from 'vscode';
import { configFiles, openProjectConfig, readConfig, tokenKey } from './helpers/file.helpers';
import { AuthenticationRequired, getMetrics, qualityGateLabels } from './helpers/sonar.helper';
import { SonarQuickStatsProvider, ViewState } from './views/quick-stats.webview';

const namespace = 'sonarqubeStatus';

export function activate(context: vscode.ExtensionContext) {
  const output = vscode.window.createOutputChannel('SonarQube Status');
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  let dashboardUri: vscode.Uri | undefined;
  status.name = 'SonarQube Quality Gate';
  status.command = `${namespace}.get`;
  const view = new SonarQuickStatsProvider(context.extensionUri, {
    refresh: () => refresh(),
    settings: () => openSettings(),
    projectConfig: () => editProjectConfig(),
    token: () => manageToken(),
    dashboard: async () => {
      if (dashboardUri) await vscode.env.openExternal(dashboardUri);
    },
  });

  let folder = currentFolder();
  let activeRequest: AbortController | undefined;

  function currentFolder() {
    const uri = vscode.window.activeTextEditor?.document.uri;
    return (uri && vscode.workspace.getWorkspaceFolder(uri)) ?? vscode.workspace.workspaceFolders?.[0];
  }

  function update(state: ViewState) {
    view.update(state);
    if (state.kind === 'report') {
      const gate = state.report.qualityGate;
      const icon = { passed: 'pass', failed: 'error', warning: 'warning', unknown: 'question' }[gate];
      status.text = `$(${icon}) SonarQube: ${qualityGateLabels[gate]}`;
      status.tooltip = `SonarQube quality gate for ${state.project}. Click to refresh.`;
      status.show();
    } else {
      dashboardUri = undefined;
      status.hide();
    }
  }

  function showError(error: unknown) {
    const message = error instanceof Error ? error.message : 'An unexpected error occurred.';
    output.appendLine(message);
    update({ kind: 'error', message });
  }

  async function refresh() {
    activeRequest?.abort();
    const request = new AbortController();
    activeRequest = request;
    if (!vscode.workspace.isTrusted || !folder) {
      const message = vscode.workspace.isTrusted
        ? 'Open a workspace folder to view its SonarQube report.'
        : 'Trust this workspace to connect to SonarQube.';
      update({ kind: 'idle', message });
      return;
    }

    update({ kind: 'loading' });
    try {
      const { project, sonarURL, token } = await readConfig(folder, context.secrets);
      if (request.signal.aborted) return;

      if (!project || !sonarURL) {
        const missing = !project && !sonarURL ? 'project key or server URL' : !project ? 'project key' : 'server URL';
        update({
          kind: 'setup',
          message: `No SonarQube ${missing} was found. Bind this folder in SonarQube for IDE or open settings.`,
        });
        return;
      }

      const report = await getMetrics({ project, sonarURL, token }, request.signal);
      if (!request.signal.aborted) {
        const dashboard = new URL(`${sonarURL}/dashboard`);
        dashboard.searchParams.set('id', project);
        dashboardUri = vscode.Uri.parse(dashboard.href);
        update({ kind: 'report', project, report, refreshedAt: Date.now() });
      }
    } catch (error) {
      if (!request.signal.aborted) {
        if (error instanceof AuthenticationRequired) {
          update({ kind: 'authentication', message: error.message });
        } else {
          showError(error);
        }
      }
    }
  }

  async function openSettings() {
    await vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id}`);
  }

  async function editProjectConfig() {
    if (folder && vscode.workspace.isTrusted) {
      try {
        await openProjectConfig(folder);
      } catch {
        showError(new Error('Unable to open or create .vscode/project.json.'));
      }
    }
  }

  async function manageToken() {
    if (!folder || !vscode.workspace.isTrusted) return;
    try {
      const { sonarURL } = await readConfig(folder, context.secrets);
      if (!sonarURL) {
        void vscode.window.showInformationMessage('Configure the SonarQube server URL first.');
        return;
      }
      const key = tokenKey(sonarURL);
      if (await context.secrets.get(key)) {
        const action = await vscode.window.showQuickPick(['Replace stored token', 'Remove stored token'], {
          title: `SonarQube access token for ${sonarURL}`,
        });
        if (!action) return;
        if (action === 'Remove stored token') {
          await context.secrets.delete(key);
          return;
        }
      }
      const token = await vscode.window.showInputBox({
        title: 'SonarQube Access Token',
        prompt: `Enter an access token for ${sonarURL}`,
        password: true,
        ignoreFocusOut: true,
        validateInput: (input) => input.trim() ? undefined : 'Enter an access token.',
      });
      if (token?.trim()) {
        await context.secrets.store(key, token.trim());
      }
    } catch (error) {
      showError(error);
    }
  }

  function refreshFolder() {
    const next = currentFolder();
    if (next?.uri.toString() !== folder?.uri.toString()) {
      folder = next;
      void refresh();
    }
  }

  const refreshForConfigFile = (uri: vscode.Uri) => {
    const activeFolder = folder;
    if (activeFolder && configFiles.some(path => uri.toString() === vscode.Uri.joinPath(activeFolder.uri, path).toString())) {
      void refresh();
    }
  };
  for (const path of configFiles) {
    const watcher = vscode.workspace.createFileSystemWatcher(`**/${path}`);
    context.subscriptions.push(watcher, watcher.onDidCreate(refreshForConfigFile),
      watcher.onDidChange(refreshForConfigFile), watcher.onDidDelete(refreshForConfigFile));
  }

  context.subscriptions.push(
    output,
    status,
    vscode.window.registerWebviewViewProvider(`${namespace}.quickInfo`, view),
    vscode.commands.registerCommand(`${namespace}.get`, async () => {
      await vscode.commands.executeCommand(`${namespace}.quickInfo.focus`);
      await refresh();
    }),
    vscode.commands.registerCommand(`${namespace}.refresh`, refresh),
    vscode.commands.registerCommand(`${namespace}.openSettings`, openSettings),
    vscode.commands.registerCommand(`${namespace}.manageToken`, manageToken),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(namespace, folder?.uri) ||
          event.affectsConfiguration('sonarlint.connectedMode', folder?.uri)) void refresh();
    }),
    vscode.window.onDidChangeActiveTextEditor(refreshFolder),
    vscode.workspace.onDidChangeWorkspaceFolders(refreshFolder),
    vscode.workspace.onDidGrantWorkspaceTrust(refresh),
    context.secrets.onDidChange(() => void refresh()),
    new vscode.Disposable(() => activeRequest?.abort()),
  );

  void refresh();
}

import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { qualityGateLabels, Report } from '../helpers/sonar.helper';

export type ViewState =
  | { kind: 'idle' | 'error' | 'setup' | 'authentication'; message: string }
  | { kind: 'loading' }
  | { kind: 'report'; project: string; report: Report; refreshedAt: number };

type Action = 'refresh' | 'settings' | 'projectConfig' | 'token' | 'dashboard';

export class SonarQuickStatsProvider implements vscode.WebviewViewProvider {
  private state: ViewState = { kind: 'loading' };
  private view?: vscode.WebviewView;
  private ready = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly actions: Record<Action, () => Promise<void>>,
  ) {}

  resolveWebviewView(view: vscode.WebviewView) {
    this.view = view;
    this.ready = false;
    const assets = vscode.Uri.joinPath(this.extensionUri, 'dist', 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [assets] };

    const messages = view.webview.onDidReceiveMessage((action: unknown) => {
      if (action === 'ready') {
        this.ready = true;
        this.update(this.state);
      } else if (typeof action === 'string' && Object.hasOwn(this.actions, action)) {
        void this.actions[action as Action]();
      }
    });
    const disposal = view.onDidDispose(() => {
      messages.dispose();
      disposal.dispose();
      if (this.view === view) {
        this.view = undefined;
        this.ready = false;
      }
    });

    const script = view.webview.asWebviewUri(vscode.Uri.joinPath(assets, 'quick-stats.js'));
    const styles = view.webview.asWebviewUri(vscode.Uri.joinPath(assets, 'quick-stats.css'));
    const nonce = randomBytes(16).toString('base64');
    view.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src 'nonce-${nonce}';">
  <link href="${styles}" rel="stylesheet">
  <title>SonarQube Quick Info</title>
</head>
<body>
  <main>
    <section id="notice" class="notice" data-state="loading" aria-labelledby="notice-title">
      <h2 id="notice-title">Fetching report</h2>
      <p id="message" role="status"></p>
      <div id="actions" hidden></div>
    </section>
    <div id="report" hidden>
      <header class="project-header">
        <h2 id="project"></h2>
        <p class="secondary">Refreshed <time id="refreshed-at"></time></p>
      </header>
      <section aria-labelledby="gate-heading" id="gate-card" class="gate-card">
        <h3 id="gate-heading">Quality Gate</h3>
        <p id="gate" role="status"></p>
        <button id="dashboard" type="button" class="dashboard">Open in SonarQube <span aria-hidden="true">↗</span></button>
      </section>
      <div id="metrics"></div>
      <p id="empty" class="secondary" hidden>No metrics are available for this project.</p>
    </div>
  </main>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }

  update(state: ViewState) {
    this.state = state;
    if (this.ready) {
      const gateLabel = state.kind === 'report' ? qualityGateLabels[state.report.qualityGate] : undefined;
      void this.view?.webview.postMessage({ state, gateLabel });
    }
  }
}

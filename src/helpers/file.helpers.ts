import * as vscode from 'vscode';
import { Config, cloudServer, connectedModeConfig, mergeConfig, normalizeServerUrl, record, scannerConfig, value } from './config';

export const configFiles = ['.vscode/project.json', '.sonarlint/connectedMode.json', 'sonar-project.properties'];

function configUri(folder: vscode.WorkspaceFolder) {
  return vscode.Uri.joinPath(folder.uri, '.vscode', 'project.json');
}

async function readText(folder: vscode.WorkspaceFolder, relativePath: string): Promise<string | undefined> {
  try {
    const content = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(folder.uri, relativePath));
    return new TextDecoder().decode(content);
  } catch (error) {
    if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return;
    throw new Error(`Unable to read ${relativePath}.`);
  }
}

function parseProjectFile(content: string | undefined): Config {
  if (content === undefined) return {};
  try {
    const parsed: unknown = JSON.parse(content);
    const fields = record(parsed);
    if (fields !== parsed) throw new Error();
    return { project: value(fields.project), sonarURL: value(fields.sonarURL), token: value(fields.token) };
  } catch {
    throw new Error('.vscode/project.json must contain a valid JSON object.');
  }
}

function parseOptionalJson(content: string | undefined): unknown {
  if (!content) return undefined;
  try {
    return JSON.parse(content);
  } catch {
    return undefined;
  }
}

export function tokenKey(server: string) {
  return `sonarqubeStatus.token:${server}`;
}

export async function readConfig(folder: vscode.WorkspaceFolder, secrets: vscode.SecretStorage): Promise<Config> {
  const settings = vscode.workspace.getConfiguration('sonarqubeStatus', folder.uri);
  const overrides = {
    project: value(settings.get('project')),
    sonarURL: value(settings.get('sonarURL')),
    token: value(settings.get('token')),
  };
  const overrideServer = overrides.sonarURL && normalizeServerUrl(overrides.sonarURL);
  const overrideToken = overrideServer && value(await secrets.get(tokenKey(overrideServer)));
  if (overrides.project && overrideServer && (overrideToken || overrides.token)) {
    return { project: overrides.project, sonarURL: overrideServer, token: overrideToken ?? overrides.token };
  }

  const [legacyContent, sharedBinding, scanner] = await Promise.all([
    readText(folder, '.vscode/project.json'),
    readText(folder, '.sonarlint/connectedMode.json'),
    readText(folder, 'sonar-project.properties'),
  ]);
  const ide = vscode.workspace.getConfiguration('sonarlint.connectedMode', folder.uri);
  // SonarQube for IDE declares the connection lists as application settings.
  // Use the user profile for these lists, since a workspace may provide its own binding.
  const connected = connectedModeConfig(ide.get('project'), parseOptionalJson(sharedBinding), {
    server: ide.inspect('connections.sonarqube')?.globalValue,
    cloud: ide.inspect('connections.sonarcloud')?.globalValue,
    legacy: ide.inspect('servers')?.globalValue,
  });

  let file: Config = {};
  let fileError: unknown;
  try {
    file = parseProjectFile(legacyContent);
  } catch (error) {
    fileError = error;
  }

  const scannerEnvironment = record(parseOptionalJson(process.env.SONAR_SCANNER_JSON_PARAMS));
  const region = value(process.env.SONAR_REGION) ?? value(scannerEnvironment['sonar.region']);
  const env = {
    project: value(process.env.SONAR_PROJECT_KEY) ?? value(scannerEnvironment['sonar.projectKey']),
    sonarURL: value(process.env.SONAR_HOST_URL) ?? value(scannerEnvironment['sonar.host.url']) ??
      (region && cloudServer(region)),
    token: value(process.env.SONAR_TOKEN) ?? value(scannerEnvironment['sonar.token']),
  };
  const config = mergeConfig(overrides, file, connected, env, scannerConfig(scanner ?? ''));
  if (fileError && (!config.project || !config.sonarURL)) {
    throw fileError;
  }
  const storedToken = config.sonarURL && (config.sonarURL === overrideServer
    ? overrideToken : value(await secrets.get(tokenKey(config.sonarURL))));
  return { ...config, token: storedToken ?? config.token };
}

export async function openProjectConfig(folder: vscode.WorkspaceFolder) {
  const uri = configUri(folder);
  try {
    await vscode.workspace.fs.stat(uri);
  } catch (error) {
    if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') {
      throw error;
    }

    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(folder.uri, '.vscode'));
    const edit = new vscode.WorkspaceEdit();
    const contents = JSON.stringify({ project: '', sonarURL: '' }, null, 2) + '\n';
    edit.createFile(uri, { ignoreIfExists: true, contents: new TextEncoder().encode(contents) });
    if (!await vscode.workspace.applyEdit(edit)) {
      throw new Error('Unable to create .vscode/project.json.');
    }
  }
  await vscode.window.showTextDocument(uri);
}

export interface Config {
  project?: string;
  sonarURL?: string;
  token?: string;
}

export function value(input: unknown): string | undefined {
  if (typeof input !== 'string') return;
  const trimmed = input.trim();
  return trimmed && !/^<[^<>]+>$/.test(trimmed) ? trimmed : undefined;
}

export function record(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
}

export function normalizeServerUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new Error('Enter a valid SonarQube server URL.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash) {
    throw new Error('Use an HTTP or HTTPS SonarQube server URL without credentials, a query, or a fragment.');
  }
  return url.href.replace(/\/+$/, '');
}

function validServer(input: string | undefined) {
  try {
    return input && normalizeServerUrl(input);
  } catch {
    return undefined;
  }
}

export function cloudServer(region: unknown): string {
  switch (value(region)?.toUpperCase()) {
    case 'US': return 'https://sonarqube.us';
    case 'AU': return 'https://sonarqube.au';
    default: return 'https://sonarcloud.io';
  }
}

function connectionList(input: unknown) {
  return Array.isArray(input) ? input.map(record) : [];
}

export function connectedModeConfig(
  binding: unknown,
  sharedBinding: unknown,
  settings: { server: unknown; cloud: unknown; legacy: unknown },
): Config {
  const server = connectionList(settings.server);
  const cloud = connectionList(settings.cloud);
  const legacy = connectionList(settings.legacy);
  const connections = [...server, ...cloud, ...legacy].flatMap((connection) => {
    const organization = value(connection.organizationKey);
    const url = validServer(value(connection.serverUrl) ?? (organization && cloudServer(connection.region)));
    return url ? [{
      id: value(connection.connectionId) ?? value(connection.serverId),
      url,
      organization,
      token: value(connection.token),
    }] : [];
  });

  const local = record(binding);
  const project = value(local.projectKey);
  const id = value(local.connectionId) ?? value(local.serverId);
  const matches = connections.filter(connection => connection.id === id);
  const connection = matches.length === 1 ? matches[0] :
    !id && connections.length === 1 ? connections[0] : undefined;

  if (project && connection) {
    return { project, sonarURL: connection.url, token: connection.token };
  }

  const shared = record(sharedBinding);
  const sharedProject = value(shared.projectKey);
  const organization = value(shared.sonarCloudOrganization);
  const sharedUrl = validServer(value(shared.sonarQubeUri) ?? (organization && cloudServer(shared.region)));
  if (sharedProject && sharedUrl) {
    const matchingConnections = connections.filter(candidate =>
      candidate.url === sharedUrl && candidate.organization === organization);
    return {
      project: sharedProject,
      sonarURL: sharedUrl,
      token: matchingConnections.length === 1 ? matchingConnections[0].token : undefined,
    };
  }

  return { project };
}

export function scannerConfig(contents: string): Config {
  const properties = new Map<string, string>();
  for (const line of contents.split(/\r?\n/)) {
    const property = /^\s*(sonar\.(?:projectKey|host\.url|organization|region))(?:\s*[:=]\s*|\s+)(.*)$/.exec(line);
    if (property) {
      properties.set(property[1], property[2].replace(/\\([:=])/g, '$1'));
    }
  }
  const host = value(properties.get('sonar.host.url'));
  const organization = value(properties.get('sonar.organization'));
  const region = value(properties.get('sonar.region'));
  return {
    project: value(properties.get('sonar.projectKey')),
    sonarURL: host ?? ((region || organization) && cloudServer(region)),
  };
}

export function mergeConfig(settings: Config, file: Config, connected: Config, env: Config, scanner: Config): Config {
  const sources = [settings, file, connected, env, scanner];
  const project = sources.find(source => source.project)?.project;
  const host = sources.find(source => source.sonarURL)?.sonarURL;
  const sonarURL = host && normalizeServerUrl(host);
  const token = [settings, file, env, connected].find(source =>
    source.token && (!source.sonarURL || validServer(source.sonarURL) === sonarURL))?.token;
  return { project, sonarURL, token };
}

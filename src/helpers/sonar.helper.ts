const metrics = {
  coverage: ['Coverage', 'percent', 'Coverage and duplication'],
  duplicated_lines_density: ['Duplicated lines', 'percent', 'Coverage and duplication'],
  duplicated_blocks: ['Duplicated blocks', 'number', 'Coverage and duplication'],
  bugs: ['Bugs', 'number', 'Code health'],
  vulnerabilities: ['Vulnerabilities', 'number', 'Code health'],
  security_hotspots: ['Security hotspots', 'number', 'Code health'],
  security_review_rating: ['Security review rating', 'rating', 'Code health'],
  code_smells: ['Code smells', 'number', 'Code health'],
  critical_violations: ['Critical issues', 'number', 'Code health'],
  sqale_rating: ['Maintainability rating', 'rating', 'Size and complexity'],
  sqale_index: ['Technical debt', 'duration', 'Size and complexity'],
  cognitive_complexity: ['Cognitive complexity', 'number', 'Size and complexity'],
  ncloc: ['Lines of code', 'number', 'Size and complexity'],
} as const;

export type QualityGate = 'passed' | 'failed' | 'warning' | 'unknown';
export interface Measure {
  label: string;
  value: string;
  group: string;
}
export interface Report {
  qualityGate: QualityGate;
  measures: Measure[];
}

export class AuthenticationRequired extends Error {}

export const qualityGateLabels: Record<QualityGate, string> = {
  passed: 'Passed',
  failed: 'Failed',
  warning: 'Warning',
  unknown: 'Unavailable',
};

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });

function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return hours ? `${hours} h${remainingMinutes ? ` ${remainingMinutes} min` : ''}` : `${minutes} min`;
}

function formatMetric(value: string, format: typeof metrics[keyof typeof metrics][1]): string | undefined {
  const numeric = Number(value);
  if (!value.trim() || !Number.isFinite(numeric)) {
    return;
  }
  switch (format) {
    case 'rating': return ['A', 'B', 'C', 'D', 'E'][numeric - 1];
    case 'percent': return percentFormat.format(numeric / 100);
    case 'duration': return formatDuration(numeric);
    case 'number': return numberFormat.format(numeric);
  }
}

function parseReport(data: unknown): Report {
  const response = data as { component?: { measures?: unknown } } | null;
  const measures = response?.component?.measures;
  if (!Array.isArray(measures)) {
    throw new Error('SonarQube returned an unexpected measures response.');
  }

  const values = new Map<string, string>();
  for (const measure of measures) {
    if (typeof measure?.metric === 'string' && typeof measure.value === 'string') {
      values.set(measure.metric, measure.value);
    }
  }

  const gate = values.get('alert_status');
  let qualityGate: QualityGate = 'unknown';
  if (gate === 'OK') qualityGate = 'passed';
  if (gate === 'ERROR') qualityGate = 'failed';
  if (gate === 'WARN') qualityGate = 'warning';

  const formatted: Measure[] = [];
  for (const [metric, [label, format, group]] of Object.entries(metrics)) {
    const rawValue = values.get(metric);
    if (rawValue !== undefined) {
      const value = formatMetric(rawValue, format);
      if (value !== undefined) {
        formatted.push({ label, value, group });
      }
    }
  }
  return { qualityGate, measures: formatted };
}

export async function getMetrics(
  config: { sonarURL: string; project: string; token?: string },
  cancellation: AbortSignal,
): Promise<Report> {
  const url = new URL(`${config.sonarURL}/api/measures/component`);
  url.searchParams.set('component', config.project);
  url.searchParams.set('metricKeys', ['alert_status', ...Object.keys(metrics)].join(','));

  const timeout = AbortSignal.timeout(15_000);
  const signal = AbortSignal.any([cancellation, timeout]);
  const request = (authorization?: string) => fetch(url, {
    headers: authorization
      ? { Authorization: authorization, Accept: 'application/json' }
      : { Accept: 'application/json' },
    redirect: 'manual',
    signal,
  });

  let response: Response;
  try {
    response = await request(config.token ? `Bearer ${config.token}` : undefined);
    if (response.status === 401 && config.token) {
      await response.body?.cancel();
      const basicToken = Buffer.from(`${config.token}:`).toString('base64');
      response = await request(`Basic ${basicToken}`);
    }
  } catch {
    if (timeout.aborted) {
      throw new Error('The SonarQube request timed out.');
    }
    throw new Error('Unable to connect to SonarQube. Check the server URL and your network connection.');
  }

  if (!response.ok) {
    await response.body?.cancel();
    if (response.status >= 300 && response.status < 400) {
      throw new Error('The SonarQube server redirected the request. Configure its final URL.');
    }
    if (!config.token && [401, 403, 404].includes(response.status)) {
      const message = response.status === 404
        ? 'SonarQube could not find this project. If it is private, provide a token with Browse access.'
        : 'This project requires a token with Browse access. Use SONAR_TOKEN or set an access token here.';
      throw new AuthenticationRequired(message);
    }
    switch (response.status) {
      case 401: throw new Error('SonarQube rejected the token. Check that it is valid.');
      case 403: throw new Error('The SonarQube token lacks permission to browse this project.');
      case 404: throw new Error('SonarQube could not find the project. Check the project key and server URL.');
      default: throw new Error(`SonarQube returned HTTP ${response.status}.`);
    }
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch {
    if (timeout.aborted) {
      throw new Error('The SonarQube request timed out.');
    }
    throw new Error('SonarQube returned an unreadable response.');
  }
  return parseReport(data);
}

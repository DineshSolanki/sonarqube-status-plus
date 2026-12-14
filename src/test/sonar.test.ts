import assert from 'node:assert/strict';
import { createServer, RequestListener } from 'node:http';
import { test, TestContext } from 'node:test';
import { AuthenticationRequired, getMetrics } from '../helpers/sonar.helper';

async function serve(context: TestContext, handle: RequestListener) {
  const server = createServer(handle);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  context.after(() => new Promise<void>((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  }));
  const address = server.address();
  assert(address && typeof address === 'object');
  return `http://127.0.0.1:${address.port}`;
}

test('encodes the project key and formats measures by metric type', async (context) => {
  const project = 'org:my project&example';
  const token = 'test-token';
  const requests: Array<{ url?: string; authorization?: string }> = [];
  const server = await serve(context, (request, response) => {
    requests.push({ url: request.url, authorization: request.headers.authorization });
    response.end(JSON.stringify({
      component: { measures: [
        { metric: 'alert_status', value: 'ERROR' },
        { metric: 'bugs', value: '0' },
        { metric: 'coverage', value: '80' },
        { metric: 'sqale_rating', value: '2.0' },
        { metric: 'sqale_index', value: '125' },
        { metric: 'unexpected', value: 'ignored' },
      ] },
    }));
  });
  const report = await getMetrics({ sonarURL: `${server}/sonar`, project, token }, new AbortController().signal);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].authorization, 'Bearer test-token');
  const url = new URL(requests[0].url ?? '', server);
  assert.equal(url.pathname, '/sonar/api/measures/component');
  assert.equal(url.searchParams.get('component'), project);
  assert(url.searchParams.get('metricKeys')?.includes('alert_status'));
  assert.equal(report.qualityGate, 'failed');
  assert.deepEqual(Object.fromEntries(report.measures.map(({ label, value }) => [label, value])), {
    Bugs: '0',
    Coverage: new Intl.NumberFormat(undefined, { style: 'percent' }).format(0.8),
    'Maintainability rating': 'B',
    'Technical debt': '2 h 5 min',
  });
});

test('retries legacy authentication and reports a missing gate as unavailable', async (context) => {
  const auth: Array<string | undefined> = [];
  const server = await serve(context, (request, response) => {
    auth.push(request.headers.authorization);
    if (auth.length === 1) {
      response.writeHead(401).end();
      return;
    }
    response.end(JSON.stringify({ component: { measures: [] } }));
  });
  const report = await getMetrics({ sonarURL: server, project: 'demo', token: 'test' }, new AbortController().signal);
  assert.deepEqual(auth, ['Bearer test', `Basic ${Buffer.from('test:').toString('base64')}`]);
  assert.deepEqual(report, { qualityGate: 'unknown', measures: [] });
});

test('rejects redirects and leaves response bodies out of error messages', async (context) => {
  const paths: Array<string | undefined> = [];
  const server = await serve(context, (request, response) => {
    paths.push(request.url);
    response.writeHead(302, { Location: '/other' }).end('private diagnostic');
  });
  await assert.rejects(
    getMetrics({ sonarURL: server, project: 'demo', token: 'test' }, new AbortController().signal),
    { message: 'The SonarQube server redirected the request. Configure its final URL.' },
  );
  assert.equal(paths.length, 1);
});

test('rejects a response without a measures array', async (context) => {
  const server = await serve(context, (_, response) => {
    response.end(JSON.stringify({ component: {} }));
  });
  await assert.rejects(
    getMetrics({ sonarURL: server, project: 'demo', token: 'test' }, new AbortController().signal),
    /unexpected measures response/,
  );
});

test('loads public reports anonymously and distinguishes projects that require a token', async (context) => {
  const server = await serve(context, (request, response) => {
    if (request.headers.authorization) {
      response.writeHead(400).end();
    } else if (request.url?.includes('component=private')) {
      response.writeHead(403).end();
    } else {
      response.end(JSON.stringify({ component: { measures: [{ metric: 'alert_status', value: 'OK' }] } }));
    }
  });
  const signal = new AbortController().signal;
  const report = await getMetrics({ sonarURL: server, project: 'public' }, signal);
  assert.equal(report.qualityGate, 'passed');
  await assert.rejects(getMetrics({ sonarURL: server, project: 'private' }, signal), AuthenticationRequired);
});

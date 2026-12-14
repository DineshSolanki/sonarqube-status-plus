import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectedModeConfig, mergeConfig, scannerConfig } from '../helpers/config';

const connections = {
  server: [
    { connectionId: 'team', serverUrl: 'https://sonar.example.com/sonar/', token: 'team-token' },
    { connectionId: 'other', serverUrl: 'https://other.example.com', token: 'other-token' },
  ],
  cloud: [
    { connectionId: 'cloud-eu', organizationKey: 'team', token: 'eu-token' },
    { connectionId: 'cloud-us', organizationKey: 'team', region: 'US', token: 'us-token' },
    { connectionId: 'cloud-au', organizationKey: 'team', region: 'AU', token: 'au-token' },
  ],
  legacy: [{ serverId: 'old', serverUrl: 'https://old.example.com', token: 'old-token' }],
};

test('resolves the bound connection by ID without guessing among named connections', () => {
  assert.deepEqual(connectedModeConfig({ projectKey: 'team:app', connectionId: 'team' }, undefined, connections), {
    project: 'team:app',
    sonarURL: 'https://sonar.example.com/sonar',
    token: 'team-token',
  });
  assert.deepEqual(connectedModeConfig({ projectKey: 'team:app', connectionId: 'unknown' }, undefined, connections), {
    project: 'team:app',
  });
});

test('supports the default connection and the legacy serverId binding', () => {
  const defaultSettings = {
    ...connections,
    server: [...connections.server, { serverUrl: 'https://default.example.com' }],
  };
  assert.equal(connectedModeConfig({ projectKey: 'app' }, undefined, defaultSettings).sonarURL, 'https://default.example.com');
  assert.equal(connectedModeConfig({ projectKey: 'app', serverId: 'old' }, undefined, connections).token, 'old-token');
});

test('uses a shared binding when its locally named connection does not exist', () => {
  assert.deepEqual(connectedModeConfig(
    { projectKey: 'app', connectionId: 'someone-elses-connection' },
    { projectKey: 'app', sonarQubeUri: 'https://sonar.example.com/sonar' },
    connections,
  ), {
    project: 'app',
    sonarURL: 'https://sonar.example.com/sonar',
    token: 'team-token',
  });
});

test('uses the right region and organization for shared Cloud bindings', () => {
  assert.deepEqual(connectedModeConfig(undefined, {
    projectKey: 'app',
    sonarCloudOrganization: 'team',
    region: 'US',
  }, connections), { project: 'app', sonarURL: 'https://sonarqube.us', token: 'us-token' });
  assert.equal(connectedModeConfig({ projectKey: 'app', connectionId: 'cloud-au' }, undefined, connections).sonarURL,
    'https://sonarqube.au');
  assert.equal(connectedModeConfig(undefined, {
    projectKey: 'app',
    sonarCloudOrganization: 'another-team',
    region: 'US',
  }, connections).token, undefined);
});

test('uses environment credentials with connected mode and scopes them to their configured URL', () => {
  const connected = { project: 'app', sonarURL: 'https://sonar.example.com/sonar' };
  const env = { sonarURL: 'https://sonar.example.com/sonar/', token: 'environment-token' };
  assert.deepEqual(mergeConfig({}, {}, connected, env, {}), { ...connected, token: 'environment-token' });

  const otherServer = { sonarURL: 'https://other.example.com' };
  assert.deepEqual(mergeConfig(otherServer, {}, { ...connected, token: 'ide-token' }, env, {}), {
    project: 'app', ...otherServer, token: undefined,
  });
});

test('combines scanner properties with environment credentials', () => {
  const scanner = scannerConfig([
    '# sonar.projectKey=ignored',
    'sonar.projectKey = team\\:project',
    'sonar.organization=team',
    'sonar.region : us',
    'sonar.token=ignored',
  ].join('\n'));
  assert.deepEqual(mergeConfig({}, {}, {}, { token: 'environment-token' }, scanner), {
    project: 'team:project', sonarURL: 'https://sonarqube.us', token: 'environment-token',
  });
});

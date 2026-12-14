(() => {
  const vscode = acquireVsCodeApi();
  const byId = (id) => document.getElementById(id);
  const notice = byId('notice');
  const noticeTitle = byId('notice-title');
  const message = byId('message');
  const actions = byId('actions');
  const report = byId('report');
  const metrics = byId('metrics');
  const timestamp = byId('refreshed-at');
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

  const noticeContent = {
    loading: ['Fetching report', []],
    idle: ['SonarQube report', []],
    setup: ['Connect a project', [['Open Settings', 'settings'], ['Open project.json', 'projectConfig']]],
    authentication: ['Access token required', [['Set Access Token', 'token'], ['Refresh', 'refresh']]],
    error: ['Report unavailable', [['Retry', 'refresh'], ['Open Settings', 'settings'], ['Open project.json', 'projectConfig']]],
  };

  function renderNotice(state) {
    const [title, buttons] = noticeContent[state.kind];
    notice.dataset.state = state.kind;
    noticeTitle.textContent = title;
    message.textContent = state.message ?? '';
    message.hidden = !state.message;
    actions.replaceChildren();
    actions.hidden = buttons.length === 0;
    for (const [label, action] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => vscode.postMessage(action));
      actions.append(button);
    }
  }

  function renderReport(state, gateLabel) {
    byId('project').textContent = state.project;
    byId('gate-card').dataset.status = state.report.qualityGate;
    byId('gate').textContent = gateLabel;
    const refreshed = new Date(state.refreshedAt);
    timestamp.dateTime = refreshed.toISOString();
    timestamp.textContent = timeFormat.format(refreshed);
    timestamp.title = refreshed.toLocaleString();

    const groups = new Map();
    for (const { group, label, value } of state.report.measures) {
      if (!groups.has(group)) {
        const section = document.createElement('section');
        const heading = document.createElement('h3');
        const list = document.createElement('dl');
        heading.textContent = group;
        section.append(heading, list);
        groups.set(group, { section, list });
      }
      const card = document.createElement('div');
      const name = document.createElement('dt');
      const score = document.createElement('dd');
      name.textContent = label;
      score.textContent = value;
      card.append(name, score);
      groups.get(group).list.append(card);
    }

    metrics.replaceChildren(...Array.from(groups.values(), ({ section }) => section));
    byId('empty').hidden = groups.size !== 0;
  }

  byId('dashboard').addEventListener('click', () => vscode.postMessage('dashboard'));
  window.addEventListener('message', ({ data: { state, gateLabel } }) => {
    report.hidden = state.kind !== 'report';
    notice.hidden = !report.hidden;
    if (report.hidden) renderNotice(state);
    else renderReport(state, gateLabel);
  });

  vscode.postMessage('ready');
})();

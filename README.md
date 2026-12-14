# SonarQube Insights for VS Code

See your SonarQube quality gate in the VS Code status bar. The sidebar groups coverage, duplication, code health, and complexity metrics, and links directly to the project dashboard. Reports use the latest analysis of the project's default branch on SonarQube Server, Community Build, or SonarQube Cloud.

[Project website](https://dineshsolanki.github.io/sonarqube-status-plus/) · [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=DineshSolanki.sonarqube-status-plus) · [Open VSX](https://open-vsx.org/extension/DineshSolanki/sonarqube-status-plus)

![SonarQube sidebar preview with a passed quality gate and grouped project metrics](images/sidebar-preview.png)

## Install and open a report

1. Install the extension from the VS Code Marketplace or Open VSX, or use **Extensions: Install from VSIX…** with a package built from this repository.
2. Open a trusted workspace in VS Code 1.101 or newer.
3. Open **SonarQube Status** in the activity bar or run **SonarQube: Get Report** from the Command Palette.

If your workspace is already bound in **SonarQube for IDE**, Insights uses the existing project and server. It also reads shared Connected Mode bindings from `.sonarlint/connectedMode.json`. In a multi-root workspace, the active editor selects the folder. If no editor belongs to a workspace folder, Insights uses the first folder.

Use **SonarQube: Refresh Report** to fetch new results. Select **Open in SonarQube** in the sidebar to view the project's dashboard in your browser.

## Authentication

Public projects can load anonymously. For a private project, provide a token with **Browse** access using whichever method is available:

- Set `SONAR_TOKEN` in the environment that starts VS Code. If you also set `SONAR_HOST_URL`, Insights uses the environment token only for that server.
- Run **SonarQube: Manage Access Token** to store, replace, or remove a token for the discovered server.
- Existing token values in legacy Insights settings, `.vscode/project.json`, or SonarQube for IDE user settings are still supported. Current SonarQube for IDE versions store tokens in their own private extension storage, so Insights needs an available token through one of the methods above.

## Project and server configuration

The first available value wins for each field.

| Priority | Source | Project and server details |
| --- | --- | --- |
| 1 | Insights settings | `sonarqubeStatus.project` and `sonarqubeStatus.sonarURL` |
| 2 | Legacy project file | `project` and `sonarURL` in `.vscode/project.json` |
| 3 | SonarQube for IDE | The folder's Connected Mode binding or shared `.sonarlint/connectedMode.json` |
| 4 | Environment | `SONAR_PROJECT_KEY`, `SONAR_HOST_URL`, `SONAR_REGION`, or corresponding scanner properties in `SONAR_SCANNER_JSON_PARAMS` |
| 5 | Scanner properties | `sonar.projectKey`, `sonar.host.url`, and Cloud organization or region in `sonar-project.properties` |

If auto-discovery needs an override, run **SonarQube: Open Settings** and set the missing field. For a self-hosted installation, include the server's context path in the base URL, for example `https://example.com/sonarqube`.

## Development

Use Node.js 22.18 or newer.

```sh
npm ci
npm test
npm run compile
code --extensionDevelopmentPath=.
```

Run `npm run watch` while editing or `npm run package` to build a VSIX. The tests use a local mock API and cover configuration discovery, request authentication, metric formatting, and quality gate states.

The tag-triggered release workflow uses [Marketplace Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing) for `publish.yml` and the `OPEN_VSX_TOKEN` secret for Open VSX. The project website is maintained on the [`gh-pages` branch](https://github.com/DineshSolanki/sonarqube-status-plus/tree/gh-pages).

## License and credits

Licensed under the [MIT License](LICENSE.md). Based on [SonarQube Project Status](https://github.com/adisreyaj/vscode-sonarqube-status) by [Adithya Sreyaj](https://github.com/adisreyaj).

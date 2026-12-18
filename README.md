# Python Agent Pro · 2.1.2

![Python Agent Pro](assets/social-preview.png)

[فارسی](README.fa.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md)

An experimental, bilingual VS Code extension that turns a local OpenAI-compatible language model into a Python coding agent. The agent plans work, reads and modifies workspace files, runs Python processes, and records evidence of progress. It includes session persistence, rollback for tracked file edits, duplicate-action detection, stall recovery, and syntax/test validation. The original distributable was a VSIX containing compiled JavaScript; this repository publishes that executable JavaScript with maintenance changes. Original TypeScript source was not supplied.

## About the Creator & AI-Assisted Development
**Iron Crow — Unity Game Developer & AI-Assisted Project Engineer**

My primary specialization is game development in Unity. I engineered the project: its concept, functional requirements, intended workflows, and development direction. Coding and implementation were carried out with the assistance of OpenAI's GPT models (ChatGPT) under my direction. My portfolio consists of AI-assisted creations. GPT assisted development; the running extension uses the local model selected by the user, not necessarily GPT.

## Screenshots
[Capture details](assets/SCREENSHOTS.md). These are browser renders of the actual extension webview, with simulated VS Code host messages and sample progress. They are not evidence of a live model run or a VS Code integration test.

| English | فارسی |
| --- | --- |
| ![English webview](assets/webview-en.png) | ![Persian webview](assets/webview-fa.png) |

## Setup
1. Install VS Code 1.100 or later, Python, and a local model server (e.g. llama.cpp) serving `/v1/models` and `/v1/chat/completions` at `http://127.0.0.1:8080`. The server should not require an API key (this version does not implement authentication). A compatible model must return the agent's JSON action format.
2. Download the VSIX from Releases, then run `code --install-extension python-agent-local-2.1.2.vsix`, or use Extensions > Install from VSIX. The extension identity is `ironworld-local.python-agent`. No automatic VS Code download or removal of unrelated extensions is performed.
3. Open a **trusted, disposable Python workspace**. Use a separate virtual environment, commit or back up the workspace, and remove secrets. Configure `pythonAgent.endpoint` and optionally `pythonAgent.pythonPath` in VS Code settings. Only loopback HTTP(S) endpoints are accepted (localhost, 127.0.0.1 or [::1]); a `/v1` suffix is optional. For Strata or llama.cpp, use its local OpenAI-compatible base URL. The extension defaults to English; click English / فارسی in the panel to switch. Open the Python Agent activity-bar view (automatic reveal is disabled by default).
4. Refresh models, select a model, describe a project, then choose Start and explicitly approve the execution warning. Resume saved sessions in the same workspace. Stop when needed. Rollback applies only to tracked edits made by the file tools, not all subprocess effects.

## Architecture
`out/extension.js` registers commands and the webview; `out/webviewProvider.js` renders UI and passes messages; `out/agentController.js` manages iterative planning, execution, validation and persisted state; `out/workspaceTools.js` provides file and process tools; `out/llamaClient.js` handles model requests and JSON recovery; `out/i18n.js` manages interface language and execution confirmation. Session data and backups live under `.vscode/python-agent/` in the target workspace. Keep them private. VS Code command translations follow editor locale; the panel language follows its setting. Tool diagnostics, model-generated text and Python logs are not comprehensively translated.

## Safety and limitations
**Not a sandbox.** The model can instruct Python to execute arbitrary code with your account's permissions, including filesystem and network effects outside the workspace. Direct file tools restrict paths and reject symlinks, junctions, hard links and common sensitive filenames, but do not detect all secrets and are not a security boundary. Use a disposable isolated environment; inspect output and diffs. The configured local model server receives project context. Loopback-only URLs, no redirects and a bounded response timeout reduce exposure but do not prove that the local server itself is trusted or offline. Rollback does not cover all side effects or concurrent user edits. Progress and validation are heuristics, not proof of correctness. A test-free project may only pass a syntax check plus entry-point evidence. VS Code host integration, live LLM behavior, Windows installation and GUI process lifetime are unverified in this environment.

## Development and tests
Run `npm test` using Node.js 22 and Python available on PATH. Tests use a small VS Code API stub and temporary directories. `python tools/build_vsix.py` generates a VSIX using the original manifest layout and current package metadata; no npm dependency download is required. The archive is structurally tested, not installed in a real VS Code host here. The preview renderer (`node tools/render-preview.js en preview.html`) uses simulated state. Run `python -m pip install playwright`, install a supported Chromium browser (or use installed Edge on Windows), and run `python tools/capture_screenshots.py` to update both gallery images using synthetic host state. See [test notes](TESTING.md).

Released under the [MIT License](LICENSE).

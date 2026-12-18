# Verification for 2.1.2

- 23 Node tests passed locally on Linux (Node.js 24 and Python), no failures or skips. Includes a real local HTTP mock server, timeout, redirect and cancellation checks, direct sensitive path and link restrictions, overlap prevention, rollback and bilingual templates/consent.
- Both generated HTML documents and embedded scripts were checked for syntax; actual current browser rendering is not run locally because a Chromium binary is unavailable. The Windows publishing script regenerates both captures and checks key controls with Playwright.
- VSIX creation and archive, manifest, content type and package version checks passed. This is not an installation test.
- The captured preview uses simulated VS Code messages and sample model state; live inference, VS Code integration, Windows installation, process-tree containment and complete localization of free-form tool/model output remain unverified.

# Verification for 2.1.1
- `node --check` on all executable JS modules: passed.
- `node --test tests/*.test.js`: 11 passed on Linux with Node 22 and Python, using a VS Code API stub. Covers rollback, canonical path aliases, traversal and symlink checks, trust/consent helper, both language templates, endpoint normalization, and a real harmless Python subprocess.
- Two Chromium render checks: passed for English and Persian, using actual webview HTML with mocked VS Code state. Checked progress, enabled/disabled buttons and current file.
- Not tested: actual VS Code host, real LLM, Windows installation, actual GUI process lifetime and end-to-end agent behavior. No TypeScript source supplied. No security audit. The screenshots use sample state, not real model performance.

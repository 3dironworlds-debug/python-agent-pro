# Verification for 2.1.1
- `node --check` on all executable JS modules: passed.
- `node --test tests/*.test.js`: 11 passed on Linux with Node 22 and Python, using a VS Code API stub. Covers rollback, canonical path aliases, traversal and symlink checks, trust/consent helper, both language templates, endpoint normalization, and a real harmless Python subprocess.
- Two Chromium render checks: passed for English and Persian, using actual webview HTML with mocked VS Code state. Checked progress, enabled/disabled buttons and current file.
- Not tested: actual VS Code host, real LLM, Windows installation, actual GUI process lifetime and end-to-end agent behavior. No TypeScript source supplied. No security audit. The screenshots use sample state, not real model performance.

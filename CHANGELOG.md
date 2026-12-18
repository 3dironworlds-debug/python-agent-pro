# 2.1.2 — Bilingual and safety maintenance update
- Loopback-only model URL, blocked redirects, bounded response bodies and timeout covering body reads.
- Exclude common sensitive paths from direct file tools and tree/search; reject hard links, special files and Windows path aliases.
- Serialize start/resume/rollback operations; check workspace identity and session storage paths; preflight rollback backups. Interrupted saved sessions can be resumed.
- Localize plan statuses, session/validation labels, consent buttons and VS Code setting descriptions.
- Validate reproducible VSIX metadata and add actual webview browser capture workflow with simulated host state.
- Live model, real VS Code host and Windows installation are still not certified.

# 2.1.1 — Bilingual experimental release
- English/Persian webview, language persistence and direction, localized primary status messages, localized command titles for Persian VS Code locale.
- Explicit approval before start/resume; declare unsupported untrusted/virtual workspaces; default auto-reveal off.
- Fix rollback tracking for deleted/recreated originals and new files edited through equivalent relative paths.
- Direct file path checks reject symlinks, junctions, Git/internal session paths; not an execution sandbox.
- Normalize optional `/v1` endpoint suffix. Use cryptographic webview nonce.
- Add reproducible VSIX packaging, bilingual documentation, browser-rendered screenshots, and automated checks.
- Retain original agent logic and identify integration gaps. See ORIGINAL-RELEASE-NOTES.md for 2.1.0.

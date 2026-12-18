"use strict";
/*---------------------------------------------------------------------------------------------
 *  Local Python Agent
 *--------------------------------------------------------------------------------------------*/
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.WorkspaceTools = void 0;
exports.formatProcessResult = formatProcessResult;
exports.getWorkspaceRoot = getWorkspaceRoot;
const child_process_1 = require("child_process");
const fsSync = require("node:fs");
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const ignoredDirectories = new Set([
    '.git', '.hg', '.svn', '.venv', 'venv', 'env', '__pycache__', '.mypy_cache', '.pytest_cache', '.ruff_cache',
    'node_modules', 'dist', 'build', '.tox', '.nox', '.idea', '.vs', '.cache', 'site-packages'
]);
const blockedSourceExtensions = new Set([
    '.js', '.jsx', '.ts', '.tsx', '.c', '.cc', '.cpp', '.cxx', '.h', '.hpp', '.cs', '.java', '.kt', '.kts', '.go', '.rs',
    '.php', '.rb', '.swift', '.m', '.mm', '.scala', '.dart', '.lua', '.r', '.fs', '.fsx', '.vb', '.sh', '.bash', '.zsh', '.ps1',
    '.bat', '.cmd', '.html', '.htm', '.css', '.scss', '.sass', '.less', '.vue', '.svelte'
]);
const allowedWritableExtensions = new Set([
    '.py', '.pyi', '.toml', '.txt', '.md', '.json', '.jsonl', '.yaml', '.yml', '.ini', '.cfg', '.csv', '.tsv'
]);
// Conservative filename/path checks, not secret-content detection or a sandbox.
function sensitiveSegment(segment) {
    const name = segment.toLowerCase();
    return ['.env', '.npmrc', '.pypirc', '.netrc', '.git-credentials', '.ssh', '.aws',
        '.gnupg', '.docker', '.kube', 'id_rsa', 'id_ed25519', 'id_ecdsa'].includes(name)
        || name.startsWith('.env.')
        || /^(?:credentials?|secrets?|passwords?|api[-_]?keys?|access[-_]?tokens?)(?:[._-]|$)/.test(name)
        || /\.(?:pem|key|pfx|p12|kdbx|sqlite3?|db)$/.test(name);
}
const guiHints = /(?:^|\n)\s*(?:from|import)\s+(?:tkinter|customtkinter|PyQt5|PyQt6|PySide2|PySide6|wx|kivy|flet|dearpygui|ttkbootstrap)\b|\.mainloop\s*\(/m;
class WorkspaceTools {
    root;
    configuredPythonPath;
    defaultCommandTimeoutMs;
    onProcessUpdate;
    activeProcess;
    backgroundProcesses = new Map();
    constructor(root, configuredPythonPath, defaultCommandTimeoutMs, onProcessUpdate) {
        this.root = root;
        this.configuredPythonPath = configuredPythonPath;
        this.defaultCommandTimeoutMs = defaultCommandTimeoutMs;
        this.onProcessUpdate = onProcessUpdate;
    }
    cancelActiveProcess() {
        this.activeProcess?.kill();
    }
    terminateBackgroundProcesses() {
        let killed = 0;
        for (const child of this.backgroundProcesses.values()) {
            try {
                child.kill();
                killed++;
            }
            catch {
                // Process may already be gone.
            }
        }
        this.backgroundProcesses.clear();
        this.notifyProcessUpdate('close', '', '', '', undefined, false);
        return killed;
    }
    cancelAllProcesses() {
        this.cancelActiveProcess();
        this.terminateBackgroundProcesses();
    }
    getBackgroundProcessCount() {
        return this.backgroundProcesses.size;
    }
    async projectTree(maxEntries = 350, maxChars = 12000) {
        const entries = [];
        await this.walk(this.root, async (_absolutePath, relativePath, isDirectory) => {
            if (entries.length >= maxEntries) {
                return false;
            }
            entries.push(`${isDirectory ? '[D]' : '[F]'} ${relativePath}`);
            return entries.join('\n').length < maxChars;
        });
        if (entries.length >= maxEntries) {
            entries.push('... tree truncated ...');
        }
        return entries.join('\n').slice(0, maxChars);
    }
    async listFiles(relativeDirectory = '.', pattern) {
        const base = this.resolveInside(relativeDirectory);
        const stat = await fs.stat(base);
        if (!stat.isDirectory()) {
            throw new Error(`${relativeDirectory} is not a directory.`);
        }
        const normalizedPattern = pattern?.toLowerCase();
        const results = [];
        await this.walk(base, async (_absolutePath, relativePath, isDirectory) => {
            if (!isDirectory && (!normalizedPattern || relativePath.toLowerCase().includes(normalizedPattern))) {
                results.push(this.toWorkspaceRelative(path.join(base, relativePath)));
            }
            return results.length < 500;
        });
        return results.length ? results.join('\n') : '(no matching files)';
    }
    async readFile(relativePath, startLine = 1, endLine) {
        const absolute = this.resolveInside(relativePath);
        const stat = await fs.stat(absolute);
        if (!stat.isFile()) {
            throw new Error(`${relativePath} is not a file.`);
        }
        if (stat.size > 4 * 1024 * 1024) {
            throw new Error(`Refusing to read a file larger than 4 MiB: ${relativePath}`);
        }
        const text = await fs.readFile(absolute, 'utf8');
        const lines = text.split(/\r?\n/);
        const safeStart = Math.max(1, Math.floor(startLine));
        const safeEnd = Math.min(lines.length, Math.floor(endLine ?? (safeStart + 399)));
        const selected = lines.slice(safeStart - 1, safeEnd).map((line, index) => `${safeStart + index}: ${line}`).join('\n');
        return `FILE ${relativePath} lines ${safeStart}-${safeEnd} of ${lines.length}\n${selected}`.slice(0, 30000);
    }
    async searchText(query, relativeDirectory = '.', caseSensitive = false) {
        if (!query) {
            throw new Error('Search query is empty.');
        }
        const base = this.resolveInside(relativeDirectory);
        const needle = caseSensitive ? query : query.toLowerCase();
        const matches = [];
        await this.walk(base, async (absolutePath, relativePath, isDirectory) => {
            if (isDirectory || matches.length >= 120) {
                return matches.length < 120;
            }
            try {
                const stat = await fs.stat(absolutePath);
                if (stat.size > 1024 * 1024 || !looksTextual(relativePath)) {
                    return true;
                }
                const text = await fs.readFile(absolutePath, 'utf8');
                const lines = text.split(/\r?\n/);
                for (let i = 0; i < lines.length && matches.length < 120; i++) {
                    const haystack = caseSensitive ? lines[i] : lines[i].toLowerCase();
                    if (haystack.includes(needle)) {
                        matches.push(`${this.toWorkspaceRelative(absolutePath)}:${i + 1}: ${lines[i].slice(0, 500)}`);
                    }
                }
            }
            catch {
                // Ignore unreadable/binary files.
            }
            return matches.length < 120;
        });
        return matches.length ? matches.join('\n') : '(no matches)';
    }
    async writeFile(relativePath, content, state) {
        relativePath = this.toWorkspaceRelative(this.resolveInside(relativePath));
        this.assertWritableProjectFile(relativePath);
        if (content.length > 6000) {
            throw new Error(`write_file chunk is too large (${content.length} chars). Maximum is 6000. Write the first <=4500 chars, then continue with append_file chunks.`);
        }
        const absolute = this.resolveInside(relativePath);
        await this.backupIfNeeded(relativePath, state);
        await fs.mkdir(path.dirname(absolute), { recursive: true });
        const existed = await exists(absolute);
        if (existed) {
            const existing = await fs.readFile(absolute, 'utf8');
            if (existing === content) return `NO_CHANGE: ${relativePath} already contains exactly this content.`;
        }
        await fs.writeFile(absolute, content, 'utf8');
        if (!existed && !state.createdFiles.includes(relativePath) && !state.modifiedFiles.includes(relativePath)) {
            state.createdFiles.push(relativePath);
        }
        if (existed && !state.createdFiles.includes(relativePath) && !state.modifiedFiles.includes(relativePath)) {
            state.modifiedFiles.push(relativePath);
        }
        trackTouchedFile(state, relativePath);
        return `Saved ${relativePath} (${Buffer.byteLength(content, 'utf8')} bytes).`;
    }
    async appendFile(relativePath, content, state) {
        relativePath = this.toWorkspaceRelative(this.resolveInside(relativePath));
        this.assertWritableProjectFile(relativePath);
        if (content.length > 6000) {
            throw new Error(`append_file chunk is too large (${content.length} chars). Maximum is 6000; keep each model chunk <=4500 chars.`);
        }
        const absolute = this.resolveInside(relativePath);
        const existed = await exists(absolute);
        if (!existed) {
            throw new Error(`append_file requires an existing file: ${relativePath}. Use write_file for the first chunk.`);
        }
        await this.backupIfNeeded(relativePath, state);
        await fs.appendFile(absolute, content, 'utf8');
        if (!state.createdFiles.includes(relativePath) && !state.modifiedFiles.includes(relativePath)) {
            state.modifiedFiles.push(relativePath);
        }
        trackTouchedFile(state, relativePath);
        return `Appended ${Buffer.byteLength(content, 'utf8')} bytes to ${relativePath}.`;
    }
    async replaceText(relativePath, oldText, newText, expectedReplacements, state) {
        relativePath = this.toWorkspaceRelative(this.resolveInside(relativePath));
        this.assertWritableProjectFile(relativePath);
        if (!oldText) {
            throw new Error('replace_text.oldText cannot be empty.');
        }
        const absolute = this.resolveInside(relativePath);
        const original = await fs.readFile(absolute, 'utf8');
        const count = countOccurrences(original, oldText);
        const expected = expectedReplacements ?? 1;
        if (count !== expected) {
            throw new Error(`Expected ${expected} replacement(s) in ${relativePath}, but found ${count}. Read the file again and use an exact unique oldText.`);
        }
        const updated = original.split(oldText).join(newText);
        if (updated === original) return `NO_CHANGE: replacement would not change ${relativePath}.`;
        await this.backupIfNeeded(relativePath, state);
        await fs.writeFile(absolute, updated, 'utf8');
        if (!state.createdFiles.includes(relativePath) && !state.modifiedFiles.includes(relativePath)) {
            state.modifiedFiles.push(relativePath);
        }
        trackTouchedFile(state, relativePath);
        return `Replaced ${count} occurrence(s) in ${relativePath}.`;
    }
    async deleteFile(relativePath, state) {
        relativePath = this.toWorkspaceRelative(this.resolveInside(relativePath));
        this.assertWritableProjectFile(relativePath);
        const absolute = this.resolveInside(relativePath);
        const stat = await fs.stat(absolute);
        if (!stat.isFile()) {
            throw new Error('delete_file can only remove files.');
        }
        await this.backupIfNeeded(relativePath, state);
        await fs.unlink(absolute);
        if (!state.createdFiles.includes(relativePath) && !state.modifiedFiles.includes(relativePath)) state.modifiedFiles.push(relativePath);
        trackTouchedFile(state, relativePath);
        return `Deleted ${relativePath}.`;
    }
    async runPython(args, cwd = '.', timeoutSeconds, env, signal) {
        if (args.length === 0) {
            throw new Error('run_python requires at least one argument.');
        }
        const workingDirectory = this.resolveInside(cwd);
        const stat = await fs.stat(workingDirectory);
        if (!stat.isDirectory()) {
            throw new Error(`Python cwd is not a directory: ${cwd}`);
        }
        const python = await this.detectPython();
        const timeoutMs = Math.max(1000, Math.min((timeoutSeconds ?? this.defaultCommandTimeoutMs / 1000) * 1000, 3600_000));
        const guiDetected = await this.isLikelyGuiRun(args, cwd);
        return this.spawnProcess(python.command, [...python.prefixArgs, ...args], workingDirectory, timeoutMs, env, signal, guiDetected ? 5000 : undefined);
    }
    async findEntrypoints(maxEntries = 20) {
        const scored = [];
        await this.walk(this.root, async (absolutePath, relativePath, isDirectory) => {
            if (isDirectory || !relativePath.toLowerCase().endsWith('.py')) {
                return true;
            }
            const normalized = relativePath.replace(/\\/g, '/');
            if (/(^|\/)tests?\//i.test(normalized) || /^test_/i.test(path.basename(normalized))) {
                return true;
            }
            let score = 0;
            const base = path.basename(normalized).toLowerCase();
            if (base === 'main.py')
                score += 100;
            if (base === 'app.py')
                score += 90;
            if (base === 'run.py')
                score += 80;
            if (base === 'gui.py')
                score += 70;
            if (base === '__main__.py')
                score += 95;
            try {
                const stat = await fs.stat(absolutePath);
                if (stat.size <= 1024 * 1024) {
                    const text = await fs.readFile(absolutePath, 'utf8');
                    if (/if\s+__name__\s*==\s*["']__main__["']\s*:/.test(text))
                        score += 60;
                    if (guiHints.test(text))
                        score += 10;
                }
            }
            catch {
                // Ignore unreadable files.
            }
            if (score > 0)
                scored.push({ path: normalized, score });
            return scored.length < 200;
        });
        scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
        return scored.slice(0, maxEntries).map(item => item.path);
    }
    async validatePythonProject(signal) {
        const syntaxScript = [
            'import pathlib, py_compile, sys',
            "skip={'.git','.venv','venv','env','__pycache__','node_modules','build','dist','.tox','.nox'}",
            'files=[p for p in pathlib.Path(".").rglob("*.py") if not any(part in skip for part in p.parts)]',
            'errors=[]',
            'for p in files:',
            '    try: py_compile.compile(str(p), doraise=True)',
            '    except Exception as e: errors.append(f"{p}: {e}")',
            'print(f"PYTHON_FILES={len(files)}")',
            'print("\\n".join(errors))',
            'if not files: print("ERROR: no Python source files found")',
            'sys.exit(1 if errors or not files else 0)',
        ].join('\n');
        const syntax = await this.runPython(['-c', syntaxScript], '.', 120, undefined, signal);
        let report = `Syntax validation\n${formatProcessResult(syntax)}`;
        if (syntax.exitCode !== 0 || syntax.running) {
            return { ok: false, report };
        }
        const hasTests = await this.hasTestFiles();
        if (!hasTests) {
            return { ok: true, report: `${report}\nNo Python test files detected. Syntax gate passed; entry-point execution is enforced separately when an entry point exists.` };
        }
        const pytest = await this.runPython(['-m', 'pytest', '-q'], '.', 300, undefined, signal);
        report += `\n\npytest\n${formatProcessResult(pytest)}`;
        if (pytest.exitCode === 0 && !pytest.running) {
            return { ok: true, report };
        }
        if (/No module named pytest/i.test(pytest.stderr)) {
            const unittest = await this.runPython(['-m', 'unittest', 'discover', '-v'], '.', 300, undefined, signal);
            report += `\n\nunittest fallback\n${formatProcessResult(unittest)}`;
            return { ok: unittest.exitCode === 0 && !unittest.running, report };
        }
        return { ok: false, report };
    }
    async rollback(state) {
        this.cancelAllProcesses();
        const backupRoot = this.backupRoot(state.sessionId);
        // Preflight every tracked path and backup before changing any files.
        for (const relativePath of [...state.modifiedFiles, ...state.createdFiles]) {
            this.assertWritableProjectFile(this.toWorkspaceRelative(this.resolveInside(relativePath)));
        }
        for (const relativePath of state.modifiedFiles) {
            const backup = path.join(backupRoot, this.toWorkspaceRelative(this.resolveInside(relativePath)));
            this.assertNoLinks(backup);
            if (!(await fs.stat(backup)).isFile()) throw new Error('Original backup is missing or invalid.');
        }
        let restored = 0;
        for (const relativePath of state.modifiedFiles) {
            const safeRelative = this.toWorkspaceRelative(this.resolveInside(relativePath));
            const backup = path.join(backupRoot, safeRelative);
            this.assertNoLinks(backup);
            if (await exists(backup)) {
                const target = this.resolveInside(relativePath);
                await fs.mkdir(path.dirname(target), { recursive: true });
                await fs.copyFile(backup, target);
                restored++;
            }
        }
        for (const relativePath of state.createdFiles) {
            const target = this.resolveInside(relativePath);
            if (await exists(target)) {
                await fs.unlink(target);
            }
        }
        return `Rollback complete. Restored ${restored} modified file(s) and removed ${state.createdFiles.length} created file(s).`;
    }
    async backupIfNeeded(relativePath, state) {
        if (state.createdFiles.includes(relativePath) || state.modifiedFiles.includes(relativePath)) {
            return;
        }
        const absolute = this.resolveInside(relativePath);
        if (!await exists(absolute)) {
            return;
        }
        const backup = path.join(this.backupRoot(state.sessionId), this.toWorkspaceRelative(absolute));
        this.assertNoLinks(backup);
        await fs.mkdir(path.dirname(backup), { recursive: true });
        await fs.copyFile(absolute, backup);
    }
    backupRoot(sessionId) {
        if (typeof sessionId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(sessionId)) throw new Error('Invalid session ID');
        const internal = path.join(this.root, '.vscode', 'python-agent', 'backups', sessionId);
        this.assertNoLinks(internal);
        return internal;
    }
    assertWritableProjectFile(relativePath) {
        const normalized = relativePath.replace(/\\/g, '/');
        if (normalized.startsWith('.vscode/python-agent/')) {
            throw new Error('Agent state files are managed internally and cannot be edited by the model.');
        }
        const ext = path.extname(normalized).toLowerCase();
        const base = path.basename(normalized).toLowerCase();
        if (blockedSourceExtensions.has(ext)) {
            throw new Error(`Python-only policy: editing ${ext || 'this'} source files is blocked.`);
        }
        if (allowedWritableExtensions.has(ext)) {
            return;
        }
        if (base === 'requirements' || base.startsWith('requirements.') || base === 'dockerfile' || base === '.gitignore') {
            return;
        }
        throw new Error(`Python-only policy: file type is not on the writable allow-list: ${relativePath}`);
    }
    resolveInside(relativePath) {
        if (!relativePath || path.isAbsolute(relativePath)) {
            throw new Error('Paths must be workspace-relative.');
        }
        if (typeof relativePath !== 'string' || /[:\0]/.test(relativePath) ||
            (process.platform !== 'win32' && relativePath.includes('\\'))) {
            throw new Error('Invalid workspace-relative path.');
        }
        // Reject Windows aliases (trailing dot or space) and alternate data streams.
        if (process.platform === 'win32' && relativePath.split(/[\\/]/).some(s =>
            s !== '.' && s !== '..' && (/[. ]$/.test(s) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)))) {
            throw new Error('Invalid Windows path component.');
        }
        const absolute = path.resolve(this.root, relativePath);
        const root = path.resolve(this.root);
        const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
        const normalizedRoot = normalize(root);
        const normalizedAbsolute = normalize(absolute);
        if (normalizedAbsolute !== normalizedRoot && !normalizedAbsolute.startsWith(normalizedRoot + path.sep)) {
            throw new Error(`Path escapes the workspace: ${relativePath}`);
        }
        const segments = path.relative(root, absolute).split(path.sep).map(x=>x.toLowerCase());
        if (segments.includes('.git') || (segments[0]==='.vscode' && segments[1]==='python-agent')) throw new Error('Internal project state is not accessible.');
        if (segments.some(sensitiveSegment)) throw new Error('Sensitive file or directory is not accessible.');
        this.assertNoLinks(absolute);
        return absolute;
    }
    assertNoLinks(absolute) {
        let current = path.resolve(this.root);
        for (const segment of path.relative(current, absolute).split(path.sep).filter(Boolean)) {
            current = path.join(current, segment);
            try {
                const stat = fsSync.lstatSync(current);
                if (stat.isSymbolicLink()) throw new Error('Symbolic links and junctions are not supported: '+current);
                if (!stat.isDirectory() && (!stat.isFile() || stat.nlink > 1)) throw new Error('Special files and hard links are not supported: '+current);
            }
            catch (err) { if (err.code !== 'ENOENT') throw err; }
        }
    }
    toWorkspaceRelative(absolutePath) {
        return path.relative(this.root, absolutePath).split(path.sep).join('/');
    }
    async detectPython() {
        if (this.configuredPythonPath.trim()) {
            return { command: this.configuredPythonPath.trim(), prefixArgs: [] };
        }
        const candidates = process.platform === 'win32'
            ? ['.venv/Scripts/python.exe', 'venv/Scripts/python.exe', 'env/Scripts/python.exe']
            : ['.venv/bin/python', 'venv/bin/python', 'env/bin/python'];
        for (const candidate of candidates) {
            const absolute = path.join(this.root, candidate);
            if (await exists(absolute)) {
                return { command: absolute, prefixArgs: [] };
            }
        }
        if (process.platform === 'win32') {
            return { command: 'py', prefixArgs: ['-3'] };
        }
        return { command: 'python3', prefixArgs: [] };
    }
    async isLikelyGuiRun(args, cwd) {
        let candidate;
        const scriptArg = args.find(arg => arg.toLowerCase().endsWith('.py') && !arg.startsWith('-'));
        if (scriptArg) {
            candidate = path.join(cwd, scriptArg);
        }
        else {
            const moduleIndex = args.findIndex(arg => arg === '-m');
            const moduleName = moduleIndex >= 0 ? args[moduleIndex + 1] : undefined;
            if (moduleName && !moduleName.startsWith('-')) {
                const moduleRelative = moduleName.replace(/\./g, '/');
                const moduleFile = path.join(cwd, `${moduleRelative}.py`);
                const packageMain = path.join(cwd, moduleRelative, '__main__.py');
                try { await fs.access(this.resolveInside(moduleFile)); candidate = moduleFile; }
                catch {
                    try { await fs.access(this.resolveInside(packageMain)); candidate = packageMain; }
                    catch { return false; }
                }
            }
        }
        if (!candidate) return false;
        try {
            const absolute = this.resolveInside(candidate);
            const stat = await fs.stat(absolute);
            if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return false;
            const text = await fs.readFile(absolute, 'utf8');
            return guiHints.test(text);
        }
        catch { return false; }
    }
    async spawnProcess(command, args, cwd, timeoutMs, env, signal, guiProbeMs) {
        if (signal?.aborted) throw new Error('Python execution cancelled before launch.');
        return new Promise((resolve, reject) => {
            const child = (0, child_process_1.spawn)(command, args, {
                cwd,
                env: { ...process.env, ...env, PYTHONUNBUFFERED: '1' },
                windowsHide: false,
                shell: false,
            });
            this.activeProcess = child;
            const displayCommand = [command, ...args].map(quoteForDisplay).join(' ');
            let stdout = '';
            let stderr = '';
            let timedOut = false;
            let cancelled = false;
            let settled = false;
            const maxOutput = 80_000;
            const append = (current, chunk) => (current + chunk.toString('utf8')).slice(-maxOutput);
            this.notifyProcessUpdate('start', displayCommand, stdout, stderr, child.pid, Boolean(guiProbeMs));
            child.stdout.on('data', chunk => {
                stdout = append(stdout, chunk);
                this.notifyProcessUpdate('output', displayCommand, stdout, stderr, child.pid, Boolean(guiProbeMs));
            });
            child.stderr.on('data', chunk => {
                stderr = append(stderr, chunk);
                this.notifyProcessUpdate('output', displayCommand, stdout, stderr, child.pid, Boolean(guiProbeMs));
            });
            child.on('error', error => {
                if (settled)
                    return;
                settled = true;
                this.activeProcess = undefined;
                reject(error);
            });
            const timeoutTimer = setTimeout(() => {
                if (settled)
                    return;
                timedOut = true;
                child.kill();
            }, timeoutMs);
            const onAbort = () => {
                if (settled)
                    return;
                cancelled = true;
                child.kill();
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) onAbort();
            let guiTimer;
            if (guiProbeMs) {
                guiTimer = setTimeout(() => {
                    if (settled || child.killed || child.exitCode !== null || !child.pid) {
                        return;
                    }
                    settled = true;
                    clearTimeout(timeoutTimer);
                    signal?.removeEventListener('abort', onAbort);
                    this.activeProcess = undefined;
                    this.backgroundProcesses.set(child.pid, child);
                    this.notifyProcessUpdate('background', displayCommand, stdout, stderr, child.pid, true);
                    resolve({
                        exitCode: null,
                        stdout,
                        stderr,
                        timedOut: false,
                        cancelled: false,
                        command: displayCommand,
                        running: true,
                        guiDetected: true,
                        pid: child.pid,
                    });
                }, guiProbeMs);
            }
            child.on('close', code => {
                if (guiTimer)
                    clearTimeout(guiTimer);
                if (child.pid)
                    this.backgroundProcesses.delete(child.pid);
                this.notifyProcessUpdate('close', displayCommand, stdout, stderr, child.pid, Boolean(guiProbeMs));
                if (settled) {
                    return;
                }
                settled = true;
                clearTimeout(timeoutTimer);
                signal?.removeEventListener('abort', onAbort);
                this.activeProcess = undefined;
                resolve({
                    exitCode: code,
                    stdout,
                    stderr,
                    timedOut,
                    cancelled,
                    command: displayCommand,
                    running: false,
                    guiDetected: Boolean(guiProbeMs),
                    pid: child.pid,
                });
            });
        });
    }
    notifyProcessUpdate(phase, command, stdout, stderr, pid, guiDetected) {
        this.onProcessUpdate?.({
            phase,
            command,
            stdout: stdout.slice(-12000),
            stderr: stderr.slice(-12000),
            pid,
            guiDetected,
            backgroundCount: this.backgroundProcesses.size,
        });
    }
    async hasTestFiles() {
        let found = false;
        await this.walk(this.root, async (_absolutePath, relativePath, isDirectory) => {
            if (!isDirectory && (/^test_.*\.py$/i.test(path.basename(relativePath)) || /(^|\/)tests?\//i.test(relativePath.replace(/\\/g, '/')) && relativePath.endsWith('.py'))) {
                found = true;
                return false;
            }
            return !found;
        });
        return found;
    }
    async walk(base, visitor) {
        const visitDirectory = async (directory) => {
            let entries;
            try {
                entries = await fs.readdir(directory, { withFileTypes: true });
            }
            catch {
                return true;
            }
            entries.sort((a, b) => a.name.localeCompare(b.name));
            for (const entry of entries) {
                const absolute = path.join(directory, entry.name);
                const segments = path.relative(this.root, absolute).toLowerCase().split(path.sep);
                if (segments[0] === '.vscode' && segments[1] === 'python-agent') {
                    continue;
                }
                if (entry.isSymbolicLink() || sensitiveSegment(entry.name)) {
                    continue;
                }
                if (entry.isDirectory() && ignoredDirectories.has(entry.name.toLowerCase())) {
                    continue;
                }
                try { this.assertNoLinks(absolute); } catch { continue; }
                const relative = path.relative(base, absolute);
                if (!await visitor(absolute, relative, entry.isDirectory())) {
                    return false;
                }
                if (entry.isDirectory() && !await visitDirectory(absolute)) {
                    return false;
                }
            }
            return true;
        };
        await visitDirectory(base);
    }
}
exports.WorkspaceTools = WorkspaceTools;
function formatProcessResult(result) {
    return [
        `COMMAND: ${result.command}`,
        `EXIT_CODE: ${result.exitCode}`,
        `RUNNING: ${result.running}`,
        `GUI_DETECTED: ${result.guiDetected}`,
        `PID: ${result.pid ?? '(none)'}`,
        `TIMED_OUT: ${result.timedOut}`,
        `CANCELLED: ${result.cancelled}`,
        `STDOUT:\n${result.stdout || '(empty)'}`,
        `STDERR:\n${result.stderr || '(empty)'}`,
    ].join('\n').slice(0, 30000);
}
function trackTouchedFile(state, relativePath) {
    const normalized = relativePath.replace(/\\/g, '/');
    state.touchedFiles ??= [];
    state.touchedFiles = [normalized, ...state.touchedFiles.filter(item => item !== normalized)].slice(0, 50);
    state.currentFile = normalized;
}
function quoteForDisplay(value) {
    return /\s/.test(value) ? JSON.stringify(value) : value;
}
function looksTextual(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    return new Set(['.py', '.pyi', '.toml', '.txt', '.md', '.json', '.jsonl', '.yaml', '.yml', '.ini', '.cfg', '.csv', '.env']).has(ext) || !ext;
}
function countOccurrences(text, needle) {
    let count = 0;
    let index = 0;
    while ((index = text.indexOf(needle, index)) >= 0) {
        count++;
        index += needle.length;
    }
    return count;
}
async function exists(filePath) {
    try {
        await fs.access(filePath);
        return true;
    }
    catch {
        return false;
    }
}
function getWorkspaceRoot() {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
        throw new Error('Open a workspace folder before starting Python Agent.');
    }
    if (folder.uri.scheme !== 'file') {
        throw new Error('Python Agent currently requires a file-based workspace.');
    }
    if (!vscode.workspace.isTrusted) {
        throw new Error('Trust this workspace before allowing the agent to execute Python.');
    }
    return folder.uri.fsPath;
}

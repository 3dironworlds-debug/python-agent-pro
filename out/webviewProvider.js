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
exports.PythonAgentViewProvider = void 0;
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const workspaceTools_1 = require("./workspaceTools");
const { language, tr, confirmRun, confirmRollback } = require("./i18n");
const translations = {"عامل می‌تواند با مجوزهای سیستم شما پایتون اجرا کند.":"Agent can execute Python with your OS permissions.","سرور: نامشخص": "Server: unknown", "تازه‌سازی مدل": "Refresh models", "مدل فعال روی llama-server": "Active local model", "پرامپت پروژه": "Project prompt", "مثلاً: یک برنامه مدیریت انبار با Python بساز، اجرا و تست کن و تا رفع همه خطاها ادامه بده...": "Example: Build a Python inventory app, run tests and fix errors.", "شروع پروژه": "Start project", "ادامه نشست": "Resume session", "توقف": "Stop", "بازگردانی تغییرات نشست": "Rollback session changes", "بستن برنامه‌های GUI": "Close GUI processes", "پیشرفت تاییدشده پروژه": "Evidence-based progress", "مرحله": "steps", "دور Agent": "Agent iterations", "خطاهای مشاهده‌شده": "Observed errors", "اعتبارسنجی نهایی": "Validation runs", "GUI فعال": "Active GUI", "دور بدون پیشرفت": "Stagnant iterations", "تکرار مسدودشده": "Duplicates blocked", "کار فعلی": "Current activity", "آماده.": "Ready.", "باز کردن": "Open", "آخرین دستور Python": "Last Python command", "هنوز دستوری اجرا نشده است.": "No command executed yet.", "خروجی زنده / آخرین خروجی": "Live / last output", "خروجی‌ای ثبت نشده است.": "No output recorded.", "فایل‌های تغییرکرده اخیر": "Recently changed files", "تغییرات همین نشست Agent بازگردانی شود؟": "Roll back changes from this agent session?", "مدلی پیدا نشد": "No model found", "سرور: آنلاین": "Server: online", "سرور: آفلاین": "Server: offline", "Agent در حال کار است...": "Agent is running...", "هنوز فایلی تغییر نکرده است.": "No files changed yet.", "در حال کار...": "Working...", "برنامه پروژه": "Project plan", "معیار: ": "Acceptance: "};
class PythonAgentViewProvider {
    controller;
    static viewType = 'pythonAgent.main';
    view;
    models = [];
    serverStatus = 'unknown';
    selectedModel;
    lastMessage = '';
    constructor(controller) {
        this.controller = controller;
        controller.onDidChange((state, message) => {
            if (message) {
                this.lastMessage = message;
            }
            void this.postState(state);
        });
    }
    resolveWebviewView(view) {
        this.view = view;
        view.webview.options = { enableScripts: true };
        view.webview.html = this.getHtml(view.webview);
        view.webview.onDidReceiveMessage(message => void this.handleMessage(message));
        void this.refreshModels();
        void this.postState(this.controller.session);
    }
    async refreshModels() {
        try {
            this.models = await this.controller.listModels();
            this.serverStatus = 'online';
            if (!this.selectedModel || !this.models.some(model => model.id === this.selectedModel)) {
                this.selectedModel = this.models[0]?.id;
            }
            this.lastMessage = this.models.length ? tr(`مدل محلی شناسایی شد: ${this.selectedModel}`, `Local model detected: ${this.selectedModel}`) : tr('سرور پاسخ داد ولی مدلی در /v1/models اعلام نشد.', 'Server responded but listed no models.');
        }
        catch (error) {
            this.models = [];
            this.serverStatus = 'offline';
            this.lastMessage = tr(`اتصال به llama-server برقرار نشد: ${String(error)}`, `Could not connect to model server: ${String(error)}`);
        }
        await this.postState(this.controller.session);
    }
    async reveal() {
        await vscode.commands.executeCommand('workbench.view.extension.python-agent');
    }
    async handleMessage(message) {
        if (!message || typeof message !== 'object') {
            return;
        }
        const record = message;
        try {
            switch (record.type) {
                case 'ready':
                    await this.postState(this.controller.session);
                    break;
                case 'changeLanguage': {
                    if (!['en','fa'].includes(record.language)) break;
                    await vscode.workspace.getConfiguration('pythonAgent').update('language', record.language, vscode.ConfigurationTarget.Global);
                    this.lastMessage = '';
                    this.view.webview.html = this.getHtml(this.view.webview);
                    await this.refreshModels();
                    break;
                }
                case 'refreshModels':
                    await this.refreshModels();
                    break;
                case 'selectModel':
                    if (typeof record.modelId === 'string') {
                        this.selectedModel = record.modelId;
                        await this.postState(this.controller.session);
                    }
                    break;
                case 'start': {
                    if (typeof record.prompt !== 'string') {
                        throw new Error('Prompt is missing.');
                    }
                    const model = typeof record.modelId === 'string' ? record.modelId : this.selectedModel;
                    if (!model) {
                        throw new Error('No model is selected. Start llama-server and refresh models first.');
                    }
                    if (!await confirmRun()) break;
                    this.selectedModel = model;
                    void this.controller.start(record.prompt, model).catch(error => this.showError(error));
                    break;
                }
                case 'resume': {
                    const model = typeof record.modelId === 'string' ? record.modelId : this.selectedModel;
                    if (!await confirmRun()) break;
                    void this.controller.resume(model).catch(error => this.showError(error));
                    break;
                }
                case 'stop':
                    this.controller.stop();
                    break;
                case 'rollback':
                    if (!await confirmRollback()) break;
                    void this.controller.rollback().catch(error => this.showError(error));
                    break;
                case 'terminateProcesses':
                    this.controller.terminateGuiProcesses();
                    break;
                case 'openFile':
                    if (typeof record.path === 'string') {
                        await this.openFile(record.path);
                    }
                    break;
            }
        }
        catch (error) {
            this.showError(error);
        }
    }
    async openFile(relativePath) {
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        const absolute = new workspaceTools_1.WorkspaceTools(root, "", 1000).resolveInside(relativePath);
        const normalizedRoot = process.platform === 'win32' ? root.toLowerCase() : root;
        const normalizedAbsolute = process.platform === 'win32' ? absolute.toLowerCase() : absolute;
        if (normalizedAbsolute !== normalizedRoot && !normalizedAbsolute.startsWith(normalizedRoot + path.sep)) {
            throw new Error('File path is outside the workspace.');
        }
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(absolute));
        await vscode.window.showTextDocument(document, { preview: false });
    }
    showError(error) {
        this.lastMessage = tr(`خطا: ${String(error)}`, `Error: ${String(error)}`);
        void this.postState(this.controller.session);
        void vscode.window.showErrorMessage(`Python Agent: ${String(error)}`);
    }
    async postState(session) {
        if (!this.view) {
            return;
        }
        await this.view.webview.postMessage({
            type: 'state',
            state: {
                status: session?.status ?? 'idle',
                serverStatus: this.serverStatus,
                models: this.models,
                selectedModel: this.selectedModel,
                session,
                message: this.lastMessage,
            },
        });
    }
    getHtml(webview) {
        const nonce = makeNonce();
        let html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<title>Python Agent</title>
<style>
	:root { color-scheme: light dark; }
	* { box-sizing: border-box; }
	body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); padding: 10px; margin: 0; }
	.stack { display: flex; flex-direction: column; gap: 9px; }
	.row { display: flex; gap: 7px; align-items: center; }
	.wrap { flex-wrap: wrap; }
	label, .section-title { font-size: 11px; color: var(--vscode-descriptionForeground); }
	.section-title { font-weight: 700; margin-top: 2px; }
	select, textarea, button { font: inherit; }
	select, textarea { width: 100%; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
	select { padding: 6px; }
	textarea { min-height: 120px; resize: vertical; padding: 8px; line-height: 1.65; direction: rtl; }
	button { border: none; padding: 7px 9px; cursor: pointer; background: var(--vscode-button-background); color: var(--vscode-button-foreground); border-radius: 2px; }
	button:hover { background: var(--vscode-button-hoverBackground); }
	button.secondary { background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
	button.small { padding: 4px 7px; font-size: 11px; }
	button:disabled { opacity: .45; cursor: default; }
	.badge { font-size: 10px; padding: 2px 7px; border-radius: 10px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
	.status { padding: 8px; border: 1px solid var(--vscode-panel-border); background: var(--vscode-editor-background); white-space: pre-wrap; font-size: 11px; line-height: 1.55; max-height: 150px; overflow: auto; direction: rtl; }
	.activity { border-right: 3px solid var(--vscode-progressBar-background); }
	.progress-shell { height: 9px; background: var(--vscode-progressBar-background); opacity: .35; border-radius: 8px; overflow: hidden; position: relative; }
	.progress-fill { height: 100%; background: var(--vscode-progressBar-background); opacity: 1; width: 0%; transition: width .25s ease; }
	.progress-row { display: flex; justify-content: space-between; font-size: 11px; color: var(--vscode-descriptionForeground); }
	.metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
	.metric { border: 1px solid var(--vscode-panel-border); background: var(--vscode-editor-background); padding: 7px; min-width: 0; }
	.metric strong { display: block; font-size: 15px; direction: ltr; text-align: center; }
	.metric span { display: block; margin-top: 2px; text-align: center; font-size: 10px; color: var(--vscode-descriptionForeground); }
	.current-file { display: flex; gap: 6px; align-items: center; border: 1px solid var(--vscode-panel-border); padding: 6px; }
	.current-file code { direction: ltr; text-align: left; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
	.console { margin: 0; padding: 8px; border: 1px solid var(--vscode-panel-border); background: var(--vscode-textCodeBlock-background, var(--vscode-editor-background)); color: var(--vscode-editor-foreground); direction: ltr; text-align: left; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; font-family: var(--vscode-editor-font-family, monospace); font-size: 10px; line-height: 1.5; }
	.files { display: flex; flex-direction: column; gap: 4px; max-height: 150px; overflow: auto; }
	.file-btn { width: 100%; text-align: left; direction: ltr; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.plan { font-size: 11px; line-height: 1.55; border-top: 1px solid var(--vscode-panel-border); padding-top: 7px; }
	.plan-item { padding: 4px 0; border-bottom: 1px solid color-mix(in srgb, var(--vscode-panel-border) 55%, transparent); }
	.plan-item.done { opacity: .58; }
	.plan-item.active { font-weight: 700; }
	.acceptance { color: var(--vscode-descriptionForeground); font-size: 10px; margin-top: 2px; }
	.meta { font-size: 10px; color: var(--vscode-descriptionForeground); direction: ltr; text-align: left; overflow-wrap: anywhere; }
</style>
</head>
<body>
<div class="stack">
    <div class="row"><strong style="flex:1">Python Agent Pro</strong><button id="language" class="secondary small">English / فارسی</button></div>
    <div class="section-title">عامل می‌تواند با مجوزهای سیستم شما پایتون اجرا کند.</div>
	<div class="row wrap">
		<span id="serverBadge" class="badge">سرور: نامشخص</span>
		<button id="refresh" class="secondary small">تازه‌سازی مدل</button>
	</div>
	<label for="model">مدل فعال روی llama-server</label>
	<select id="model"></select>
	<label for="prompt">پرامپت پروژه</label>
	<textarea id="prompt" placeholder="مثلاً: یک برنامه مدیریت انبار با Python بساز، اجرا و تست کن و تا رفع همه خطاها ادامه بده..."></textarea>
	<div class="row wrap">
		<button id="start">شروع پروژه</button>
		<button id="resume" class="secondary">ادامه نشست</button>
		<button id="stop" class="secondary">توقف</button>
	</div>
	<div class="row wrap">
		<button id="rollback" class="secondary small">بازگردانی تغییرات نشست</button>
		<button id="terminate" class="secondary small">بستن برنامه‌های GUI</button>
	</div>

	<div class="section-title">پیشرفت تاییدشده پروژه</div>
	<div class="progress-row"><span id="progressLabel">0%</span><span id="planCounter">0/0 مرحله</span></div>
	<div class="progress-shell"><div id="progressFill" class="progress-fill"></div></div>

	<div class="metrics">
		<div class="metric"><strong id="iterationMetric">0</strong><span>دور Agent</span></div>
		<div class="metric"><strong id="errorMetric">0</strong><span>خطاهای مشاهده‌شده</span></div>
		<div class="metric"><strong id="validationMetric">0</strong><span>اعتبارسنجی نهایی</span></div>
		<div class="metric"><strong id="guiMetric">0</strong><span>GUI فعال</span></div>
		<div class="metric"><strong id="stallMetric">0</strong><span>دور بدون پیشرفت</span></div>
		<div class="metric"><strong id="duplicateMetric">0</strong><span>تکرار مسدودشده</span></div>
	</div>

	<div class="section-title">کار فعلی</div>
	<div id="activity" class="status activity">آماده.</div>
	<div id="currentFileBox" class="current-file" style="display:none">
		<code id="currentFile"></code>
		<button id="openCurrent" class="small">باز کردن</button>
	</div>

	<div class="section-title">آخرین دستور Python</div>
	<pre id="lastCommand" class="console">هنوز دستوری اجرا نشده است.</pre>
	<div class="section-title">خروجی زنده / آخرین خروجی</div>
	<pre id="lastOutput" class="console">خروجی‌ای ثبت نشده است.</pre>

	<div class="section-title">فایل‌های تغییرکرده اخیر</div>
	<div id="files" class="files"></div>

	<div id="meta" class="meta"></div>
	<div id="status" class="status">آماده.</div>
	<div id="plan" class="plan"></div>
</div>
<script nonce="${nonce}">
	const vscode = acquireVsCodeApi();
	const $ = id => document.getElementById(id);
	const model = $('model');
	const prompt = $('prompt');
	const start = $('start');
	const resume = $('resume');
	const stop = $('stop');
	const rollback = $('rollback');
	const terminate = $('terminate');
	const refresh = $('refresh');
    const saved = vscode.getState?.();
    if (saved && typeof saved.draft === 'string') prompt.value = saved.draft;
    prompt.addEventListener('input', () => vscode.setState?.({draft: prompt.value}));
    $('language').addEventListener('click', () => {
        vscode.setState?.({draft: prompt.value});
        vscode.postMessage({type:'changeLanguage', language:document.documentElement.lang==='fa'?'en':'fa'});
    });
	let latestState;

	refresh.addEventListener('click', () => vscode.postMessage({ type: 'refreshModels' }));
	model.addEventListener('change', () => vscode.postMessage({ type: 'selectModel', modelId: model.value }));
	start.addEventListener('click', () => vscode.postMessage({ type: 'start', prompt: prompt.value, modelId: model.value }));
	resume.addEventListener('click', () => vscode.postMessage({ type: 'resume', modelId: model.value }));
	stop.addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
	terminate.addEventListener('click', () => vscode.postMessage({ type: 'terminateProcesses' }));
	rollback.addEventListener('click', () => vscode.postMessage({ type: 'rollback' }));
	$('openCurrent').addEventListener('click', () => {
		const file = latestState?.session?.currentFile;
		if (file) vscode.postMessage({ type: 'openFile', path: file });
	});

	window.addEventListener('message', event => {
		if (event.data?.type !== 'state') return;
		latestState = event.data.state;
		render(latestState);
	});

	function render(state) {
		const selected = state.selectedModel || '';
		model.innerHTML = '';
		for (const item of state.models || []) {
			const option = document.createElement('option');
			option.value = item.id;
			option.textContent = item.id;
			option.selected = item.id === selected;
			model.appendChild(option);
		}
		if (!state.models?.length) {
			const option = document.createElement('option');
			option.textContent = 'مدلی پیدا نشد';
			option.value = '';
			model.appendChild(option);
		}
		$('serverBadge').textContent = state.serverStatus === 'online' ? 'سرور: آنلاین' : state.serverStatus === 'offline' ? 'سرور: آفلاین' : 'سرور: نامشخص';
		const running = state.status === 'running';
		start.disabled = running || !selected;
		resume.disabled = running || !state.session || !selected;
		stop.disabled = !running;
		rollback.disabled = running || !state.session;

		const s = state.session;
		$('status').textContent = state.message || (running ? 'Agent در حال کار است...' : 'آماده.');
		if (!s) {
			$('activity').textContent = 'آماده.';
			$('progressLabel').textContent = '0%';
			$('progressFill').style.width = '0%';
			$('planCounter').textContent = '0/0 مرحله';
			$('iterationMetric').textContent = '0';
			$('errorMetric').textContent = '0';
			$('validationMetric').textContent = '0';
			$('guiMetric').textContent = '0';
			$('stallMetric').textContent = '0';
			$('duplicateMetric').textContent = '0';
			$('meta').textContent = '';
			$('plan').innerHTML = '';
			$('files').innerHTML = '<span class="section-title">هنوز فایلی تغییر نکرده است.</span>';
			$('currentFileBox').style.display = 'none';
			terminate.disabled = true;
			return;
		}

		if (!prompt.value && s.userPrompt) prompt.value = s.userPrompt;
		const progress = Math.max(0, Math.min(100, Number(s.progress || 0)));
		$('progressLabel').textContent = progress + '%';
		$('progressFill').style.width = progress + '%';
		const done = (s.plan || []).filter(step => step.status === 'done').length;
		$('planCounter').textContent = done + '/' + (s.plan || []).length + ' مرحله';
		$('iterationMetric').textContent = String(s.iteration || 0);
		$('errorMetric').textContent = String(s.errorCount || 0);
		$('validationMetric').textContent = String(s.validationRuns || 0);
		$('guiMetric').textContent = String(s.activeGuiProcesses || 0);
		$('stallMetric').textContent = String(s.stagnantIterations || 0);
		$('duplicateMetric').textContent = String(s.duplicateBlocks || 0);
		terminate.disabled = !(s.activeGuiProcesses > 0);
		$('activity').textContent = s.currentSummary || state.message || 'در حال کار...';
		$('lastCommand').textContent = s.lastCommand || 'هنوز دستوری اجرا نشده است.';
		$('lastOutput').textContent = s.lastOutput || 'خروجی‌ای ثبت نشده است.';

		if (s.currentFile) {
			$('currentFileBox').style.display = 'flex';
			$('currentFile').textContent = s.currentFile;
		} else {
			$('currentFileBox').style.display = 'none';
		}

        const fa = document.documentElement.lang === 'fa';
        const statusLabels = fa ? { running:'در حال اجرا', stopped:'متوقف', finished:'پایان‌یافته', error:'خطا', idle:'آماده'} : {running:'Running',stopped:'Stopped',finished:'Finished',error:'Error',idle:'Ready'};
        const planLabels = fa ? {pending:'در انتظار',active:'در حال انجام',done:'انجام‌شده'} : {pending:'Pending',active:'In progress',done:'Done'};
        $('meta').dir = fa ? 'rtl' : 'ltr';
        $('meta').style.textAlign = fa ? 'right' : 'left';
        $('meta').style.direction = fa ? 'rtl' : 'ltr';
        $('meta').textContent = (fa ? 'نشست: ' : 'Session: ') + s.sessionId + (fa ? ' | وضعیت: ' : ' | Status: ') + (statusLabels[s.status] || '-') + (fa ? ' | نتیجه اعتبارسنجی: ' : ' | Validation result: ') + (s.lastValidationOk ? (fa ? 'موفق' : 'Passed') : (fa ? 'تأیید نشده' : 'Not passed'));
		$('plan').innerHTML = '<strong>برنامه پروژه</strong><br>' + (s.plan || []).map(step => {
			const title = escapeHtml(step.title);
			const acceptance = step.acceptance ? '<div class="acceptance">معیار: ' + escapeHtml(step.acceptance) + '</div>' : '';
            const status = ['pending','active','done'].includes(step.status) ? step.status : 'pending';
            return '<div class="plan-item ' + status + '">[' + escapeHtml(planLabels[status]) + '] ' + title + acceptance + '</div>';
		}).join('');

		const changed = s.touchedFiles || [...(s.modifiedFiles || []), ...(s.createdFiles || [])];
		$('files').innerHTML = '';
		if (!changed.length) {
			$('files').innerHTML = '<span class="section-title">هنوز فایلی تغییر نکرده است.</span>';
		} else {
			for (const file of changed.slice(0, 20)) {
				const button = document.createElement('button');
				button.className = 'file-btn small';
				button.textContent = file;
				button.title = 'باز کردن ' + file;
				button.addEventListener('click', () => vscode.postMessage({ type: 'openFile', path: file }));
				$('files').appendChild(button);
			}
		}
	}

	function escapeHtml(text) {
		return String(text).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
	}
	vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
        if (language() === 'en') {
            html = html.replace('lang="fa" dir="rtl"','lang="en" dir="ltr"').replaceAll('direction: rtl','direction: ltr');
            for (const [fa,en] of Object.entries(translations).sort((a,b)=>b[0].length-a[0].length)) html = html.replaceAll(fa,en);
        }
        return html;
    }
}
exports.PythonAgentViewProvider = PythonAgentViewProvider;
function makeNonce() { return require('node:crypto').randomBytes(24).toString('base64'); }

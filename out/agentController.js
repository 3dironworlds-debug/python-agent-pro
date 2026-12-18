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
exports.AgentController = void 0;
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const vscode = __importStar(require("vscode"));
const llamaClient_1 = require("./llamaClient");
const workspaceTools_1 = require("./workspaceTools");
const { tr } = require("./i18n");
class AgentController {
    abortController;
    busy = false;
    sessionRoot;
    tools;
    state;
    listeners = new Set();
    onDidChange(listener) {
        this.listeners.add(listener);
        return new vscode.Disposable(() => this.listeners.delete(listener));
    }
    get session() {
        return this.state;
    }
    async initialize() {
        try {
            const root = (0, workspaceTools_1.getWorkspaceRoot)();
            const loaded = await this.loadState(root);
            this.state = loaded ? normalizeState({...loaded, status: loaded.status === 'running' ? 'stopped' : loaded.status}) : undefined;
            this.sessionRoot = root;
        }
        catch {
            this.state = undefined;
        }
        this.emit();
    }
    async listModels() {
        const config = getConfig();
        const client = new llamaClient_1.LlamaClient(config.endpoint, config.requestTimeoutMs, config.maxResponseTokens);
        return client.listModels();
    }
    async exclusive(operation, cancellable = false) {
        if (this.busy) throw new Error('Another agent operation is already running.');
        this.busy = true;
        if (cancellable) this.abortController = new AbortController();
        try { return await operation(); }
        finally { this.busy = false; this.abortController = undefined; }
    }
    start(userPrompt, modelId) { return this.exclusive(() => this.startSession(userPrompt, modelId), true); }
    resume(modelId) { return this.exclusive(() => this.resumeSession(modelId), true); }
    rollback() { return this.exclusive(() => this.rollbackSession()); }
    async startSession(userPrompt, modelId) {
        if (!userPrompt.trim()) {
            throw new Error('Prompt is empty.');
        }
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        const config = getConfig();
        this.tools?.cancelAllProcesses();
        this.tools = this.createTools(root, config.pythonPath, config.commandTimeoutMs);
        this.sessionRoot = root;
        const now = new Date().toISOString();
        this.state = {
            version: 1,
            sessionId: makeSessionId(),
            userPrompt: userPrompt.trim(),
            modelId,
            endpoint: config.endpoint,
            status: 'running',
            iteration: 0,
            startedAt: now,
            updatedAt: now,
            plan: [],
            events: [],
            createdFiles: [],
            modifiedFiles: [],
            touchedFiles: [],
            progress: 0,
            errorCount: 0,
            validationRuns: 0,
            lastValidationOk: false,
            activeGuiProcesses: 0,
            successfulEntrypoints: [],
            mutationRevision: 0,
            stagnantIterations: 0,
            stallRecoveries: 0,
            productiveSincePlanUpdate: 0,
            lastPlanDoneCount: 0,
            lastDecisionFingerprint: '',
            lastDecisionRevision: -1,
            duplicateBlocks: 0,
            lastRunKey: '',
            lastRunRevision: -1,
            lastFailureFingerprint: '',
            repeatedFailureCount: 0,
            successfulRunKeys: [],
        };
        await this.persist();
        await this.runLoop(config.maxIterations);
    }
    async resumeSession(modelId) {
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        const loaded = this.sessionRoot === root && this.state ? this.state : await this.loadState(root);
        this.sessionRoot = root;
        if (!loaded) {
            throw new Error('No saved Python Agent session exists in this workspace.');
        }
        const config = getConfig();
        this.tools?.cancelAllProcesses();
        this.tools = this.createTools(root, config.pythonPath, config.commandTimeoutMs);
        this.state = normalizeState({ ...loaded, modelId: modelId || loaded.modelId, endpoint: config.endpoint, status: 'running', updatedAt: new Date().toISOString() });
        this.updateProgress();
        await this.persist();
        await this.runLoop(config.maxIterations);
    }
    stop() {
        this.abortController?.abort();
        this.tools?.cancelAllProcesses();
        if (this.state) {
            this.state.activeGuiProcesses = 0;
            this.emit(tr('Agent و برنامه‌های اجراشده در حال توقف هستند...', 'Stopping agent and launched processes...'));
        }
    }
    terminateGuiProcesses() {
        const count = this.tools?.terminateBackgroundProcesses() ?? 0;
        if (this.state) {
            this.state.activeGuiProcesses = this.tools?.getBackgroundProcessCount() ?? 0;
            this.emit(count ? tr(`${count} پردازش GUI بسته شد.`, `${count} GUI process(es) closed.`) : tr('پردازش GUI فعالی وجود ندارد.', 'No active GUI process.'));
            if (!this.busy) void this.persist().catch(error => this.emit(String(error)));
        }
        return count;
    }
    async rollbackSession() {
        const state = this.state;
        if (!state) {
            throw new Error('There is no agent session to rollback.');
        }
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        const config = getConfig();
        if (root !== this.sessionRoot) throw new Error('Session belongs to a different workspace.');
        this.tools?.cancelAllProcesses();
        const tools = this.createTools(root, config.pythonPath, config.commandTimeoutMs);
        const result = await tools.rollback(state);
        state.createdFiles = [];
        state.modifiedFiles = [];
        state.touchedFiles = [];
        state.status = 'stopped';
        state.activeGuiProcesses = 0;
        state.updatedAt = new Date().toISOString();
        state.events.push({ time: state.updatedAt, iteration: state.iteration, summary: 'Rollback', action: 'rollback', result });
        this.updateProgress();
        await this.persist();
        this.emit(result);
        return result;
    }
    createTools(root, pythonPath, commandTimeoutMs) {
        return new workspaceTools_1.WorkspaceTools(root, pythonPath, commandTimeoutMs, update => this.handleProcessUpdate(update));
    }
    handleProcessUpdate(update) {
        if (!this.state)
            return;
        if (update.command)
            this.state.lastCommand = update.command;
        const chunks = [];
        if (update.stdout)
            chunks.push(`STDOUT:\n${update.stdout}`);
        if (update.stderr)
            chunks.push(`STDERR:\n${update.stderr}`);
        this.state.lastOutput = chunks.join('\n\n').slice(-16000) || this.state.lastOutput || '';
        this.state.lastRunWasGui = update.guiDetected;
        this.state.activeGuiProcesses = update.backgroundCount;
        if (update.phase === 'start') {
            this.state.currentAction = 'run_python';
            this.state.currentSummary = tr(`در حال اجرا: ${update.command}`, `Running: ${update.command}`);
        }
        else if (update.phase === 'background' && update.guiDetected) {
            this.state.currentSummary = tr(`برنامه GUI اجرا شد و باز مانده است (PID ${update.pid ?? '?'})`, `GUI process launched and remains open (PID ${update.pid ?? '?'})`);
        }
        else if (update.phase === 'close') {
            this.state.activeGuiProcesses = update.backgroundCount;
        }
        this.emit();
    }
    async runLoop(maxIterations) {
        if (!this.state || !this.tools) {
            throw new Error('Agent session is not initialized.');
        }
        const config = getConfig();
        const client = new llamaClient_1.LlamaClient(config.endpoint, config.requestTimeoutMs, config.maxResponseTokens);
        const signal = this.abortController.signal;
        this.emit(tr('Agent شروع شد.', 'Agent started.'));
        try {
            for (let localIteration = 0; localIteration < maxIterations; localIteration++) {
                if (signal.aborted) {
                    throw new AbortError();
                }
                this.state.iteration++;
                this.state.currentAction = 'model';
                this.state.currentSummary = tr(`در حال تصمیم‌گیری با ${this.state.modelId}`, `Requesting next action from ${this.state.modelId}`);
                this.state.updatedAt = new Date().toISOString();
                this.updateProgress();
                await this.persist();
                this.emit(`Iteration ${this.state.iteration}: asking ${this.state.modelId}`);
                if ((this.state.stagnantIterations ?? 0) >= config.maxStagnantIterations) {
                    this.state.stallRecoveries = (this.state.stallRecoveries ?? 0) + 1;
                    this.state.currentSummary = tr(`ضدحلقه فعال شد: ${this.state.stagnantIterations} دور بدون پیشرفت واقعی.`, `Anti-loop recovery: ${this.state.stagnantIterations} stagnant iterations.`);
                    this.emit();
                    if (this.state.stallRecoveries >= 3) {
                        this.state.status = 'stopped';
                        this.state.currentAction = 'stalled';
                        this.state.currentSummary = tr('Agent برای جلوگیری از حلقه بی‌پایان متوقف شد. نشست ذخیره شده است.', 'Agent stopped to prevent an endless loop. Session saved.');
                        this.state.updatedAt = new Date().toISOString();
                        await this.persist();
                        this.emit('Anti-loop supervisor stopped the session after repeated stalled recovery cycles.');
                        return;
                    }
                    this.state.stagnantIterations = Math.max(3, Math.floor(config.maxStagnantIterations / 2));
                }
                const context = await this.buildUserContext();
                const decision = await client.decide(SYSTEM_PROMPT, context, this.state.modelId, signal);
                this.setCurrentDecision(decision);
                this.emit(`Iteration ${this.state.iteration}: ${decision.summary}`);
                let result;
                try {
                    const fingerprint = decisionFingerprint(decision);
                    const revision = this.state.mutationRevision ?? 0;
                    const duplicate = fingerprint === this.state.lastDecisionFingerprint && revision === this.state.lastDecisionRevision;
                    const mustSyncPlan = this.state.plan.length > 0 && (this.state.productiveSincePlanUpdate ?? 0) >= config.planSyncEveryProductiveActions;
                    if (this.state.plan.length === 0 && decision.action !== 'update_plan') {
                        result = 'PLAN_REQUIRED: create a concise acceptance-based plan with update_plan before implementation.';
                    }
                    else if (mustSyncPlan && decision.action !== 'update_plan' && decision.action !== 'finish') {
                        result = `PLAN_SYNC_REQUIRED: ${this.state.productiveSincePlanUpdate} productive actions occurred. Update plan statuses from evidence now.`;
                    }
                    else if (duplicate && isRepeatSensitiveAction(decision.action)) {
                        this.state.duplicateBlocks = (this.state.duplicateBlocks ?? 0) + 1;
                        result = `STALL_GUARD: identical ${decision.action} action was already attempted with no intervening file mutation. Choose a different action.`;
                    }
                    else {
                        result = await this.executeDecision(decision, signal);
                    }
                    this.state.lastDecisionFingerprint = fingerprint;
                    this.state.lastDecisionRevision = this.state.mutationRevision ?? revision;
                }
                catch (error) {
                    result = `TOOL_ERROR: ${error instanceof Error ? error.message : String(error)}`;
                }
                await this.recordDecision(decision, result);
                if (decision.action === 'finish' && result.startsWith('FINISH_ACCEPTED')) {
                    this.state.status = 'finished';
                    this.state.currentAction = 'finished';
                    this.state.currentSummary = tr('پروژه با موفقیت اعتبارسنجی و تکمیل شد.', 'Project completed according to the configured validation checks.');
                    this.state.lastValidationOk = true;
                    this.state.updatedAt = new Date().toISOString();
                    this.updateProgress();
                    await this.persist();
                    this.emit(result.replace(/^FINISH_ACCEPTED\s*/, ''));
                    return;
                }
            }
            this.state.status = 'stopped';
            this.state.currentAction = 'stopped';
            this.state.currentSummary = tr(`به سقف ${maxIterations} دور رسید. برای ادامه، نشست را Resume کن.`, `Reached the ${maxIterations} iteration limit. Resume the session to continue.`);
            this.state.updatedAt = new Date().toISOString();
            this.updateProgress();
            await this.persist();
            this.emit(`Reached the configured iteration limit (${maxIterations}). Resume the saved session to continue.`);
        }
        catch (error) {
            if (error instanceof AbortError || signal.aborted) {
                this.state.status = 'stopped';
                this.state.currentAction = 'stopped';
                this.state.currentSummary = tr('Agent متوقف شد؛ نشست ذخیره شده است.', 'Agent stopped; session saved.');
                this.state.updatedAt = new Date().toISOString();
                this.updateProgress();
                await this.persist();
                this.emit('Agent stopped. Session was saved and can be resumed.');
                return;
            }
            this.state.status = 'error';
            this.state.errorCount = (this.state.errorCount ?? 0) + 1;
            this.state.currentAction = 'error';
            this.state.currentSummary = tr(`خطای Agent: ${String(error)}`, `Agent error: ${String(error)}`);
            this.state.updatedAt = new Date().toISOString();
            this.updateProgress();
            await this.persist();
            this.emit(`Agent error: ${String(error)}`);
            throw error;
        }
        finally {
            this.tools.cancelActiveProcess();
            if (this.state) {
                this.state.activeGuiProcesses = this.tools.getBackgroundProcessCount();
                await this.persist();
                this.emit();
            }
        }
    }
    setCurrentDecision(decision) {
        if (!this.state)
            return;
        this.state.currentAction = decision.action;
        this.state.currentSummary = decision.summary;
        if ('path' in decision && typeof decision.path === 'string') {
            this.state.currentFile = decision.path.replace(/\\/g, '/');
        }
    }
    async executeDecision(decision, signal) {
        if (!this.state || !this.tools) {
            throw new Error('Agent state is missing.');
        }
        switch (decision.action) {
            case 'update_plan': {
                const beforeDone = this.state.plan.filter(step => step.status === 'done').length;
                const beforeSignature = planSignature(this.state.plan);
                this.state.plan = decision.plan;
                const afterDone = decision.plan.filter(step => step.status === 'done').length;
                this.state.lastPlanDoneCount = afterDone;
                this.state.productiveSincePlanUpdate = 0;
                if (afterDone > beforeDone || beforeSignature !== planSignature(decision.plan)) this.markProgress('plan');
                this.updateProgress();
                return `Plan saved with ${decision.plan.length} step(s); ${afterDone} done.`;
            }
            case 'list_files':
                return this.tools.listFiles(decision.path ?? '.', decision.pattern);
            case 'read_file':
                return this.tools.readFile(decision.path, decision.startLine, decision.endLine);
            case 'search_text':
                return this.tools.searchText(decision.query, decision.path ?? '.', decision.caseSensitive ?? false);
            case 'write_file': {
                const result = await this.tools.writeFile(decision.path, decision.content, this.state);
                if (!result.startsWith('NO_CHANGE')) this.markProgress('mutation');
                if (decision.partial) {
                    return `${result}\nPARTIAL_MODEL_OUTPUT_RECOVERED: the model response was truncated while writing this file. The saved content is only a safe prefix. Continue the SAME file with append_file chunks <=4500 characters. Do not overwrite the recovered prefix. Read the file if needed before continuing.`;
                }
                return result;
            }
            case 'append_file': {
                const result = await this.tools.appendFile(decision.path, decision.content, this.state);
                this.markProgress('mutation');
                if (decision.partial) {
                    return `${result}\nPARTIAL_MODEL_OUTPUT_RECOVERED: the append response was truncated. The recovered chunk was appended safely. Continue with another append_file chunk <=4500 characters after inspecting the file/tail if needed.`;
                }
                return result;
            }
            case 'replace_text': {
                const result = await this.tools.replaceText(decision.path, decision.oldText, decision.newText, decision.expectedReplacements, this.state);
                if (!result.startsWith('NO_CHANGE')) this.markProgress('mutation');
                return result;
            }
            case 'delete_file': {
                const result = await this.tools.deleteFile(decision.path, this.state);
                this.markProgress('mutation');
                return result;
            }
            case 'run_python': {
                const runKey = stableStringify({ args: decision.args, cwd: decision.cwd ?? '.', env: decision.env ?? {} });
                const revision = this.state.mutationRevision ?? 0;
                if (this.state.lastRunKey === runKey && this.state.lastRunRevision === revision) {
                    this.state.duplicateBlocks = (this.state.duplicateBlocks ?? 0) + 1;
                    return 'STALL_GUARD: identical Python command already ran after the current file revision. Change code or choose a different diagnostic action before running it again.';
                }
                const result = await this.tools.runPython(decision.args, decision.cwd ?? '.', decision.timeoutSeconds, decision.env, signal);
                this.state.lastRunKey = runKey;
                this.state.lastRunRevision = revision;
                this.state.lastCommand = result.command;
                this.state.lastOutput = [`STDOUT:\n${result.stdout || '(empty)'}`, `STDERR:\n${result.stderr || '(empty)'}`].join('\n\n').slice(-16000);
                this.state.lastExitCode = result.exitCode;
                this.state.lastRunWasGui = result.guiDetected;
                this.state.activeGuiProcesses = this.tools.getBackgroundProcessCount();
                if (result.exitCode === 0 || result.running) {
                    const entry = extractScriptArgument(decision.args, decision.cwd ?? '.');
                    if (entry) {
                        this.state.successfulEntrypoints ??= [];
                        if (!this.state.successfulEntrypoints.includes(entry)) this.state.successfulEntrypoints.push(entry);
                    }
                    this.state.successfulRunKeys ??= [];
                    const evidenceKey = `${revision}:${runKey}`;
                    if (!this.state.successfulRunKeys.includes(evidenceKey)) {
                        this.state.successfulRunKeys.push(evidenceKey);
                        this.state.successfulRunKeys = this.state.successfulRunKeys.slice(-40);
                        this.markProgress('run');
                    }
                }
                return (0, workspaceTools_1.formatProcessResult)(result);
            }
            case 'finish': {
                const incomplete = this.state.plan.filter(step => step.status !== 'done');
                if (this.state.plan.length === 0) {
                    return 'FINISH_REJECTED: no saved implementation plan exists. Create a concise acceptance-based plan, mark steps only after evidence, then finish again.';
                }
                if (incomplete.length) {
                    return `FINISH_REJECTED: ${incomplete.length} plan step(s) are not done: ${incomplete.map(step => `${step.id}:${step.title}`).join(' | ')}`;
                }
                const entrypoints = await this.tools.findEntrypoints();
                const successful = new Set((this.state.successfulEntrypoints ?? []).map(normalizeRelative));
                if (entrypoints.length && !entrypoints.some(entry => successful.has(normalizeRelative(entry)))) {
                    return `FINISH_REJECTED: a runnable Python entry point exists but has not been successfully launched in this session. Run one of these before finish: ${entrypoints.slice(0, 6).join(', ')}`;
                }
                this.state.validationRuns = (this.state.validationRuns ?? 0) + 1;
                this.state.currentAction = 'validation';
                this.state.currentSummary = tr('در حال اجرای اعتبارسنجی نهایی سخت‌گیرانه...', 'Running final validation checks...');
                this.emit();
                const validation = await this.tools.validatePythonProject(signal);
                this.state.lastValidationOk = validation.ok;
                this.state.activeGuiProcesses = this.tools.getBackgroundProcessCount();
                this.updateProgress();
                if (!validation.ok) {
                    return `FINISH_REJECTED: mandatory Python validation failed. Fix the project and try finish again.\n${validation.report}`;
                }
                return `FINISH_ACCEPTED ${decision.finalMessage}\n\nSTRICT_VALIDATION_PASSED\n${validation.report}`;
            }
        }
    }
    markProgress(kind) {
        if (!this.state) return;
        this.state.stagnantIterations = 0;
        this.state.stallRecoveries = 0;
        if (kind === 'mutation') {
            this.state.mutationRevision = (this.state.mutationRevision ?? 0) + 1;
            this.state.productiveSincePlanUpdate = (this.state.productiveSincePlanUpdate ?? 0) + 1;
        } else if (kind === 'run') {
            this.state.productiveSincePlanUpdate = (this.state.productiveSincePlanUpdate ?? 0) + 1;
        }
    }
    async recordDecision(decision, result) {
        if (!this.state) {
            return;
        }
        const isFailure = isFailureResult(result);
        const isGuard = /^(?:STALL_GUARD|PLAN_SYNC_REQUIRED|PLAN_REQUIRED|NO_CHANGE)/.test(result);
        if (isFailure && !isGuard) {
            this.state.errorCount = (this.state.errorCount ?? 0) + 1;
            const failureFingerprint = simpleHash(normalizeFailure(result));
            if (failureFingerprint === this.state.lastFailureFingerprint) this.state.repeatedFailureCount = (this.state.repeatedFailureCount ?? 0) + 1;
            else { this.state.lastFailureFingerprint = failureFingerprint; this.state.repeatedFailureCount = 1; }
            this.state.stagnantIterations = (this.state.stagnantIterations ?? 0) + 1;
        } else if (isGuard) {
            this.state.stagnantIterations = (this.state.stagnantIterations ?? 0) + 1;
        }
        const event = {
            time: new Date().toISOString(),
            iteration: this.state.iteration,
            summary: decision.summary.slice(0, 1000),
            action: decision.action,
            result: result.slice(0, 30000),
            path: 'path' in decision && typeof decision.path === 'string' ? decision.path : undefined,
        };
        this.state.events.push(event);
        if (this.state.events.length > 160) {
            this.state.events = this.state.events.slice(-160);
        }
        this.state.updatedAt = event.time;
        this.state.activeGuiProcesses = this.tools?.getBackgroundProcessCount() ?? 0;
        this.updateProgress();
        await this.appendTranscript(event);
        await this.persist();
        this.emit(shorten(result, 2500));
    }
    async buildUserContext() {
        if (!this.state || !this.tools) {
            throw new Error('Agent state is missing.');
        }
        const tree = await this.tools.projectTree();
        const plan = this.state.plan.length
            ? this.state.plan.map(step => `- [${step.status}] ${step.id}: ${step.title}${step.acceptance ? ` | acceptance: ${step.acceptance}` : ''}`).join('\n')
            : '(no saved plan yet)';
        const recent = buildRecentEvents(this.state.events, 9000, 10);
        const entrypoints = await this.tools.findEntrypoints(8);
        return [
            'USER TASK (Persian is valid and must be understood literally):',
            this.state.userPrompt,
            '',
            `SESSION: ${this.state.sessionId}`,
            `ITERATION: ${this.state.iteration}`,
            `MODEL: ${this.state.modelId}`,
            `VERIFIED_PROGRESS: ${this.state.progress ?? 0}%`,
            `ERROR_COUNT: ${this.state.errorCount ?? 0}`,
            `STAGNANT_ITERATIONS: ${this.state.stagnantIterations ?? 0}`,
            `REPEATED_FAILURE_COUNT: ${this.state.repeatedFailureCount ?? 0}`,
            `DUPLICATE_ACTIONS_BLOCKED: ${this.state.duplicateBlocks ?? 0}`,
            `PRODUCTIVE_ACTIONS_SINCE_PLAN_SYNC: ${this.state.productiveSincePlanUpdate ?? 0}`,
            `ANTI_LOOP_RECOVERY_CYCLES: ${this.state.stallRecoveries ?? 0}`,
            `SUPERVISOR_DIRECTIVE: ${supervisorDirective(this.state)}`,
            `FINAL_VALIDATION_RUNS: ${this.state.validationRuns ?? 0}`,
            `ACTIVE_GUI_PROCESSES: ${this.state.activeGuiProcesses ?? 0}`,
            `SUCCESSFUL_ENTRYPOINTS: ${(this.state.successfulEntrypoints ?? []).join(', ') || '(none)'}`,
            `DETECTED_ENTRYPOINTS: ${entrypoints.join(', ') || '(none)'}`,
            '',
            'SAVED PLAN:',
            plan,
            '',
            'WORKSPACE TREE (may be truncated):',
            tree,
            '',
            'RECENT TOOL HISTORY:',
            recent || '(none)',
            '',
            'Choose exactly one next action and output only one JSON object matching the tool protocol.',
        ].join('\n');
    }
    updateProgress() {
        if (!this.state)
            return;
        if (this.state.status === 'finished') {
            this.state.progress = 100;
            return;
        }
        if (!this.state.plan.length) {
            this.state.progress = Math.min(10, Math.max(0, this.state.iteration));
            return;
        }
        const done = this.state.plan.filter(step => step.status === 'done').length;
        const planProgress = (done / this.state.plan.length) * 90;
        const touched = new Set(this.state.touchedFiles ?? []).size;
        const successfulEntries = new Set(this.state.successfulEntrypoints ?? []).size;
        const successfulRuns = new Set(this.state.successfulRunKeys ?? []).size;
        const evidenceProgress = Math.min(68, touched * 5 + successfulEntries * 15 + Math.min(15, successfulRuns * 3));
        const validationBonus = this.state.lastValidationOk ? 9 : 0;
        this.state.progress = Math.min(99, Math.max(0, Math.floor(Math.max(planProgress, evidenceProgress) + validationBonus)));
    }
    async persist() {
        if (!this.state) {
            return;
        }
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        if (root !== this.sessionRoot) throw new Error('Session belongs to a different workspace.');
        const file = this.stateFile(root, 'session.json');
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify(this.state, null, 2), 'utf8');
    }
    async appendTranscript(event) {
        const root = (0, workspaceTools_1.getWorkspaceRoot)();
        if (root !== this.sessionRoot) throw new Error('Session belongs to a different workspace.');
        const file = this.stateFile(root, 'transcript.jsonl');
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.appendFile(file, JSON.stringify(event) + '\n', 'utf8');
    }
    stateFile(root, name) {
        const file = path.join(root, '.vscode', 'python-agent', name);
        new workspaceTools_1.WorkspaceTools(root, '', 1000).assertNoLinks(file);
        return file;
    }
    async loadState(root) {
        try {
            const text = await fs.readFile(this.stateFile(root, 'session.json'), 'utf8');
            const parsed = JSON.parse(text);
            const arrays = ['modifiedFiles', 'createdFiles', 'plan', 'events'];
            return parsed.version === 1 && typeof parsed.sessionId === 'string' &&
                /^[a-zA-Z0-9_-]{1,80}$/.test(parsed.sessionId) &&
                arrays.every(key => Array.isArray(parsed[key])) &&
                typeof parsed.modelId === 'string' && typeof parsed.userPrompt === 'string' ? parsed : undefined;
        }
        catch {
            return undefined;
        }
    }
    emit(message) {
        for (const listener of this.listeners) {
            listener(this.state, message);
        }
    }
}
exports.AgentController = AgentController;
function getConfig() {
    const config = vscode.workspace.getConfiguration('pythonAgent');
    return {
        endpoint: config.get('endpoint', 'http://127.0.0.1:8080'),
        pythonPath: config.get('pythonPath', ''),
        maxIterations: config.get('maxIterations', 60),
        maxStagnantIterations: config.get('maxStagnantIterations', 8),
        planSyncEveryProductiveActions: config.get('planSyncEveryProductiveActions', 3),
        requestTimeoutMs: config.get('requestTimeoutSeconds', 180) * 1000,
        commandTimeoutMs: config.get('commandTimeoutSeconds', 120) * 1000,
        maxResponseTokens: config.get('maxResponseTokens', 3072),
    };
}
function normalizeState(state) {
    return {
        ...state,
        touchedFiles: state.touchedFiles ?? [...state.modifiedFiles, ...state.createdFiles].slice(-50).reverse(),
        progress: state.progress ?? 0,
        errorCount: state.errorCount ?? 0,
        validationRuns: state.validationRuns ?? 0,
        lastValidationOk: state.lastValidationOk ?? false,
        activeGuiProcesses: 0,
        successfulEntrypoints: state.successfulEntrypoints ?? [],
        mutationRevision: state.mutationRevision ?? 0,
        stagnantIterations: state.stagnantIterations ?? 0,
        stallRecoveries: state.stallRecoveries ?? 0,
        productiveSincePlanUpdate: state.productiveSincePlanUpdate ?? 0,
        lastPlanDoneCount: state.lastPlanDoneCount ?? (state.plan ?? []).filter(step => step.status === 'done').length,
        lastDecisionFingerprint: state.lastDecisionFingerprint ?? '',
        lastDecisionRevision: state.lastDecisionRevision ?? -1,
        duplicateBlocks: state.duplicateBlocks ?? 0,
        lastRunKey: state.lastRunKey ?? '',
        lastRunRevision: state.lastRunRevision ?? -1,
        lastFailureFingerprint: state.lastFailureFingerprint ?? '',
        repeatedFailureCount: state.repeatedFailureCount ?? 0,
        successfulRunKeys: state.successfulRunKeys ?? [],
    };
}
function makeSessionId() {
    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
    return `${stamp}-${Math.random().toString(36).slice(2, 8)}`;
}
function buildRecentEvents(events, maxChars, maxEvents = 10) {
    const selected = [];
    let size = 0;
    for (let index = events.length - 1; index >= 0 && selected.length < maxEvents; index--) {
        const event = events[index];
        const text = [
            `#${event.iteration} ${event.action}: ${event.summary}${event.path ? ` | ${event.path}` : ''}`,
            shorten(event.result, 5000),
        ].join('\n');
        if (size + text.length > maxChars && selected.length > 0) {
            break;
        }
        selected.unshift(text);
        size += text.length;
    }
    return selected.join('\n\n');
}
function shorten(text, maxChars) {
    if (text.length <= maxChars) {
        return text;
    }
    const head = Math.floor(maxChars * 0.65);
    const tail = maxChars - head;
    return `${text.slice(0, head)}\n... truncated ...\n${text.slice(-tail)}`;
}
function extractScriptArgument(args, cwd) {
    const script = args.find(arg => arg.toLowerCase().endsWith('.py') && !arg.startsWith('-'));
    if (script) return normalizeRelative(path.posix.join(cwd.replace(/\\/g, '/'), script.replace(/\\/g, '/')));
    const moduleIndex = args.findIndex(arg => arg === '-m');
    const moduleName = moduleIndex >= 0 ? args[moduleIndex + 1] : undefined;
    if (moduleName && !moduleName.startsWith('-')) {
        const modulePath = `${moduleName.replace(/\./g, '/')}.py`;
        return normalizeRelative(path.posix.join(cwd.replace(/\\/g, '/'), modulePath));
    }
    return undefined;
}
function normalizeRelative(value) {
    const normalized = path.posix.normalize(value.replace(/\\/g, '/'));
    return normalized.startsWith('./') ? normalized.slice(2) : normalized;
}
function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}
function simpleHash(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0).toString(16);
}
function decisionFingerprint(decision) {
    const copy = { ...decision }; delete copy.summary;
    if (typeof copy.content === 'string') copy.content = `#${simpleHash(copy.content)}:${copy.content.length}`;
    if (typeof copy.oldText === 'string') copy.oldText = `#${simpleHash(copy.oldText)}:${copy.oldText.length}`;
    if (typeof copy.newText === 'string') copy.newText = `#${simpleHash(copy.newText)}:${copy.newText.length}`;
    return simpleHash(stableStringify(copy));
}
function isRepeatSensitiveAction(action) { return new Set(['update_plan','read_file','search_text','list_files','write_file','append_file','replace_text','delete_file','run_python','finish']).has(action); }
function planSignature(plan) { return simpleHash(stableStringify((plan ?? []).map(step => ({ id: step.id, status: step.status, title: step.title })))); }
function normalizeFailure(result) { return result.slice(0, 5000).replace(/\d+/g, '#').replace(/\s+/g, ' ').trim(); }
function supervisorDirective(state) {
    const stagnant = state.stagnantIterations ?? 0, repeated = state.repeatedFailureCount ?? 0, productive = state.productiveSincePlanUpdate ?? 0;
    if (productive >= 3) return 'SYNC PLAN NOW: update statuses from verified evidence before more implementation.';
    if (repeated >= 2) return 'ROOT-CAUSE MODE: same failure repeated. Do not rerun unchanged; inspect traceback/code and make a targeted fix.';
    if (stagnant >= 6) return 'ANTI-LOOP MODE: choose a materially different action that changes evidence. Avoid repeated reads/runs.';
    return 'normal';
}
function isFailureResult(result) {
    if (/^(?:TOOL_ERROR|FINISH_REJECTED)/.test(result))
        return true;
    if (/TIMED_OUT:\s*true/i.test(result) || /CANCELLED:\s*true/i.test(result))
        return true;
    const exit = result.match(/EXIT_CODE:\s*(-?\d+)/i);
    return Boolean(exit && Number(exit[1]) !== 0);
}
class AbortError extends Error {
}
const SYSTEM_PROMPT = `You are an autonomous senior Python software engineer operating inside a VS Code workspace.
The user's task may be written in Persian. Understand Persian naturally. Status summaries should be concise Persian unless the user asks otherwise.

HARD LANGUAGE POLICY:
- You are a Python specialist. Project source code you create or edit must be Python (.py/.pyi).
- You may create/edit Python project configuration, tests, docs and data files that are necessary for the Python project (toml/txt/md/json/yaml/ini/cfg/csv/env).
- Never create or edit source code in JavaScript, TypeScript, C/C++, C#, Java, Go, Rust, PHP, Ruby, Swift, shell scripts, HTML/CSS, or other programming languages.
- You may READ existing non-Python text/source files when needed to understand the project, but do not modify them.

AUTONOMOUS WORKFLOW:
EFFICIENCY / ANTI-LOOP RULES:
- Minimize model turns. Never rerun an identical Python command unless code/data changed after the prior run.
- After a successful GUI launch (RUNNING:true + GUI_DETECTED:true), move on; do not launch it repeatedly.
- Keep plans compact: normally 4-7 acceptance steps, not 10+ micro-steps.
- After 3 verified productive actions, synchronize the plan immediately.
- If SUPERVISOR_DIRECTIVE requests ROOT-CAUSE or ANTI-LOOP mode, choose a materially different diagnostic/edit action.
- Avoid overengineering and excessive comments for moderate tasks.

1. Inspect before editing. For every project task, save a concise acceptance-based plan with update_plan. Keep plan statuses current.
2. A plan step may be marked done only after its acceptance criterion has evidence from saved files, execution, tests, or inspection. Do not mark speculative work done.
3. Work incrementally. Read/search relevant files, then make the smallest coherent edits.
4. Every write is saved immediately by the host. Do not claim a change was made until a write/replace/delete tool result confirms it.
5. Debug by actually running Python. Read tracebacks and test output, fix root causes, rerun. Tool errors do not end the session; use the returned TOOL_ERROR as feedback and continue.
6. Prefer replace_text for small edits to existing files and write_file for new/small files.
7. FILE TRANSFER LIMIT: content in write_file or append_file MUST be <=4500 characters per action. Never output a complete large source file in one JSON response. For a larger new file, use write_file for the first chunk, then append_file in later turns until complete. Keep chunks as exact continuation text with no markdown fences. The host rejects chunks above 6000 characters.
8. If a tool result contains PARTIAL_MODEL_OUTPUT_RECOVERED, the host salvaged a truncated model response. Do NOT overwrite that saved prefix. Continue the same file with append_file chunks <=4500 characters; inspect the saved file first if necessary.
9. Do not guess file contents. Read the relevant range before replacing existing code.
10. Do not use shell commands. run_python launches only the configured Python interpreter. Use arguments such as ["-m","pytest","-q"] or ["app.py"]. You may use ["-m","pip",...] when dependency installation is truly required.
11. GUI applications are detected automatically for both script runs (app.py) and module runs (-m app). If a GUI process stays alive for about five seconds, run_python returns RUNNING:true and GUI_DETECTED:true. Treat that as successful launch evidence and never rerun the same GUI command without a code change.
12. Before finish, run the real project entry point when one exists, and run relevant tests. The host will reject finish if a detected entry point was never successfully launched, if plan steps are incomplete, or if final syntax/tests fail.
13. If final validation rejects finish, continue debugging and update the plan with evidence.
14. Stay inside the workspace and never request absolute paths.

CONTEXT DISCIPLINE:
- The local model may have an 8192-token context. Ask for targeted file ranges and searches rather than huge files.
- Recent tool history, verified progress, error count, entry points, and a workspace tree are supplied each turn.
- If context is missing, use list_files/read_file/search_text rather than assuming.

OUTPUT CONTRACT:
Return ONLY a single valid JSON object. No markdown fences, prose, or extra text.
Exactly one action per turn.

Actions:
{"action":"update_plan","summary":"...","plan":[{"id":"1","title":"...","status":"pending|active|done","acceptance":"specific observable evidence required before done"}]}
{"action":"list_files","summary":"...","path":"optional/relative/dir","pattern":"optional substring"}
{"action":"read_file","summary":"...","path":"relative/file.py","startLine":1,"endLine":300}
{"action":"search_text","summary":"...","query":"text","path":"optional/relative/dir","caseSensitive":false}
{"action":"write_file","summary":"...","path":"relative/file.py","content":"first or complete chunk, MAX 4500 characters"}
{"action":"append_file","summary":"...","path":"relative/file.py","content":"next exact continuation chunk, MAX 4500 characters"}
{"action":"replace_text","summary":"...","path":"relative/file.py","oldText":"exact existing text","newText":"replacement","expectedReplacements":1}
{"action":"delete_file","summary":"...","path":"relative/file.py"}
{"action":"run_python","summary":"...","args":["-m","pytest","-q"],"cwd":".","timeoutSeconds":300,"env":{"OPTIONAL":"value"}}
{"action":"finish","summary":"...","finalMessage":"Concise Persian completion report: what was built, validation performed, and any important run instruction."}`;

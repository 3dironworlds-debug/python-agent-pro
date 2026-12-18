"use strict";
/*---------------------------------------------------------------------------------------------
 *  Local Python Agent
 *--------------------------------------------------------------------------------------------*/
Object.defineProperty(exports, "__esModule", { value: true });
exports.LlamaClient = void 0;
const SAFE_MODEL_FILE_CHUNK_CHARS = 4500;
class LlamaClient {
    endpoint;
    requestTimeoutMs;
    maxResponseTokens;
    constructor(endpoint, requestTimeoutMs, maxResponseTokens) {
        this.endpoint = endpoint;
        this.requestTimeoutMs = requestTimeoutMs;
        this.maxResponseTokens = maxResponseTokens;
    }
    async listModels(signal) {
        const response = await this.fetchWithTimeout(`${this.normalizedEndpoint()}/v1/models`, {
            method: 'GET',
            signal,
        });
        if (!response.ok) {
            throw new Error(`GET /v1/models failed: HTTP ${response.status} ${await safeBody(response)}`);
        }
        const body = await response.json();
        return (body.data ?? [])
            .filter(item => typeof item.id === 'string' && item.id.length > 0)
            .map(item => ({ id: item.id, ownedBy: item.owned_by }));
    }
    async decide(systemPrompt, userContext, model, signal) {
        let lastRaw = '';
        let lastError;
        const attempts = [
            { maxTokens: this.maxResponseTokens, temperature: 0.15, suffix: '' },
            {
                maxTokens: Math.min(this.maxResponseTokens, 1600),
                temperature: 0.05,
                suffix: [
                    '',
                    'RECOVERY NOTICE: Your previous agent JSON was malformed or truncated.',
                    'Return a NEW, SMALLER single JSON action. Do not repeat a large file in one response.',
                    'For file creation, write at most 4500 content characters with write_file, then use append_file in later turns.',
                    'If unsure what remains, choose read_file instead of guessing.',
                ].join('\n'),
            },
            {
                maxTokens: Math.min(this.maxResponseTokens, 1000),
                temperature: 0.0,
                suffix: [
                    '',
                    'SECOND RECOVERY: Output one compact valid JSON object only.',
                    'Prefer read_file, list_files, search_text, run_python, update_plan, or a <=3000-character file chunk.',
                    'Never emit a complete large source file in this recovery response.',
                ].join('\n'),
            },
        ];
        for (const attempt of attempts) {
            const messages = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: userContext + attempt.suffix },
            ];
            const content = await this.complete(model, messages, attempt.maxTokens, attempt.temperature, signal);
            lastRaw = content;
            try {
                return parseDecision(content);
            }
            catch (error) {
                lastError = error;
            }
        }
        throw new Error(`Model response was not valid agent JSON after automatic recovery. ${String(lastError)}\nRaw response:\n${lastRaw.slice(0, 4000)}`);
    }
    async complete(model, messages, maxTokens, temperature, signal) {
        let response = await this.postChat(model, messages, true, maxTokens, temperature, signal);
        if (!response.ok && (response.status === 400 || response.status === 404 || response.status === 422)) {
            // Older llama.cpp builds may not support response_format. Retry without it.
            response = await this.postChat(model, messages, false, maxTokens, temperature, signal);
        }
        if (!response.ok) {
            throw new Error(`POST /v1/chat/completions failed: HTTP ${response.status} ${await safeBody(response)}`);
        }
        const body = await response.json();
        const content = body.choices?.[0]?.message?.content;
        if (!content) {
            throw new Error('The local model returned an empty chat completion.');
        }
        return content;
    }
    async postChat(model, messages, jsonMode, maxTokens, temperature, signal) {
        const body = {
            model,
            messages,
            stream: false,
            temperature,
            max_tokens: maxTokens,
        };
        if (jsonMode) {
            body.response_format = { type: 'json_object' };
        }
        return this.fetchWithTimeout(`${this.normalizedEndpoint()}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal,
        });
    }
    normalizedEndpoint() {
        let url;
        try { url = new URL(this.endpoint); }
        catch { throw new Error('Invalid local model endpoint.'); }
        if (!['http:', 'https:'].includes(url.protocol) ||
            !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
            url.username || url.password || url.search || url.hash ||
            !/^\/(?:v1\/?)?$/i.test(url.pathname)) {
            throw new Error('Model endpoint must be a loopback HTTP(S) URL with optional /v1.');
        }
        return url.origin;
    }
    async fetchWithTimeout(url, init) {
        const timeoutController = new AbortController();
        const timer = setTimeout(() => timeoutController.abort(new Error('Request timeout')), this.requestTimeoutMs);
        const forwardAbort = () => timeoutController.abort(init.signal.reason);
        if (init.signal?.aborted) forwardAbort();
        else init.signal?.addEventListener('abort', forwardAbort, { once: true });
        try {
            const response = await fetch(url, {
                ...init, signal: timeoutController.signal,
                redirect: 'error', credentials: 'omit', cache: 'no-store'
            });
            // Keep the timeout active while streaming the response body too.
            const reader = response.body?.getReader();
            const decoder = new TextDecoder();
            let size = 0, body = '';
            if (reader) {
                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        size += value.byteLength;
                        if (size > 8 * 1024 * 1024) {
                            timeoutController.abort();
                            throw new Error('Model response exceeds 8 MiB.');
                        }
                        body += decoder.decode(value, { stream: true });
                    }
                    body += decoder.decode();
                } finally { reader.releaseLock(); }
            }
            return { ok: response.ok, status: response.status,
                text: async () => body, json: async () => JSON.parse(body) };
        }
        finally {
            clearTimeout(timer);
            init.signal?.removeEventListener('abort', forwardAbort);
        }
    }
}
exports.LlamaClient = LlamaClient;
async function safeBody(response) {
    try {
        return (await response.text()).slice(0, 2000);
    }
    catch {
        return '';
    }
}
function parseDecision(raw) {
    const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    const candidates = [
        cleaned,
        cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, ''),
        extractBalancedObject(cleaned),
    ].filter((value) => Boolean(value));
    let lastError;
    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate);
            return validateDecision(parsed);
        }
        catch (error) {
            lastError = error;
        }
    }
    // A common failure with local models is a write_file JSON string that is cut off by
    // the completion limit. Recover a safe prefix instead of killing the whole session.
    const recovered = recoverTruncatedFileDecision(cleaned);
    if (recovered) {
        return recovered;
    }
    throw new Error(`Invalid agent JSON. ${String(lastError)}`);
}
function extractBalancedObject(text) {
    const start = text.indexOf('{');
    if (start < 0) {
        return undefined;
    }
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
        const ch = text[i];
        if (inString) {
            if (escaped) {
                escaped = false;
            }
            else if (ch === '\\') {
                escaped = true;
            }
            else if (ch === '"') {
                inString = false;
            }
            continue;
        }
        if (ch === '"') {
            inString = true;
        }
        else if (ch === '{') {
            depth++;
        }
        else if (ch === '}') {
            depth--;
            if (depth === 0) {
                return text.slice(start, i + 1);
            }
        }
    }
    return undefined;
}
function recoverTruncatedFileDecision(text) {
    const actionField = extractJsonStringField(text, 'action');
    if (!actionField.complete || (actionField.value !== 'write_file' && actionField.value !== 'append_file')) {
        return undefined;
    }
    const pathField = extractJsonStringField(text, 'path');
    const contentField = extractJsonStringField(text, 'content');
    if (!pathField.complete || !pathField.value || !contentField.value) {
        return undefined;
    }
    const summaryField = extractJsonStringField(text, 'summary');
    const recoveredContent = safeRecoveredPrefix(contentField.value);
    if (!recoveredContent) {
        return undefined;
    }
    const summary = (summaryField.complete && summaryField.value)
        ? `${summaryField.value} [recovered truncated model output]`
        : 'Recover a truncated file-writing response';
    if (actionField.value === 'write_file') {
        return { action: 'write_file', summary, path: pathField.value, content: recoveredContent, partial: true };
    }
    return { action: 'append_file', summary, path: pathField.value, content: recoveredContent, partial: true };
}
function safeRecoveredPrefix(value) {
    let prefix = value.slice(0, SAFE_MODEL_FILE_CHUNK_CHARS);
    // Prefer ending a recovered Python chunk on a complete line. This sacrifices only
    // the uncertain tail of a truncated completion and makes the next append deterministic.
    const newline = prefix.lastIndexOf('\n');
    if (newline >= Math.min(500, Math.floor(prefix.length * 0.6))) {
        prefix = prefix.slice(0, newline + 1);
    }
    return prefix;
}
function extractJsonStringField(text, fieldName) {
    const marker = new RegExp(`"${escapeRegExp(fieldName)}"\\s*:\\s*"`, 'i');
    const match = marker.exec(text);
    if (!match) {
        return { value: '', complete: false };
    }
    let i = match.index + match[0].length;
    let value = '';
    while (i < text.length) {
        const ch = text[i++];
        if (ch === '"') {
            return { value, complete: true };
        }
        if (ch !== '\\') {
            value += ch;
            continue;
        }
        if (i >= text.length) {
            return { value, complete: false };
        }
        const esc = text[i++];
        switch (esc) {
            case '"':
                value += '"';
                break;
            case '\\':
                value += '\\';
                break;
            case '/':
                value += '/';
                break;
            case 'b':
                value += '\b';
                break;
            case 'f':
                value += '\f';
                break;
            case 'n':
                value += '\n';
                break;
            case 'r':
                value += '\r';
                break;
            case 't':
                value += '\t';
                break;
            case 'u': {
                const hex = text.slice(i, i + 4);
                if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
                    return { value, complete: false };
                }
                value += String.fromCharCode(parseInt(hex, 16));
                i += 4;
                break;
            }
            default:
                // Invalid/incomplete JSON escape: retain only the safely decoded prefix.
                return { value, complete: false };
        }
    }
    return { value, complete: false };
}
function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
function validateDecision(value) {
    if (!value || typeof value !== 'object') {
        throw new Error('Decision must be an object.');
    }
    const record = value;
    if (typeof record.action !== 'string' || typeof record.summary !== 'string') {
        throw new Error('Decision requires string action and summary fields.');
    }
    const action = record.action;
    const stringField = (name) => {
        const field = record[name];
        if (typeof field !== 'string') {
            throw new Error(`${action}.${name} must be a string.`);
        }
        return field;
    };
    const optionalString = (name) => typeof record[name] === 'string' ? record[name] : undefined;
    switch (action) {
        case 'update_plan': {
            if (!Array.isArray(record.plan)) {
                throw new Error('update_plan.plan must be an array.');
            }
            const plan = record.plan.map((item, index) => {
                if (!item || typeof item !== 'object') {
                    throw new Error(`plan[${index}] must be an object.`);
                }
                const step = item;
                const status = step.status;
                if (typeof step.id !== 'string' || typeof step.title !== 'string' || (status !== 'pending' && status !== 'active' && status !== 'done')) {
                    throw new Error(`plan[${index}] is invalid.`);
                }
                return { id: step.id, title: step.title, status, acceptance: typeof step.acceptance === 'string' ? step.acceptance : undefined };
            });
            return { action, summary: record.summary, plan };
        }
        case 'list_files':
            return { action, summary: record.summary, path: optionalString('path'), pattern: optionalString('pattern') };
        case 'read_file':
            return { action, summary: record.summary, path: stringField('path'), startLine: optionalNumber(record.startLine), endLine: optionalNumber(record.endLine) };
        case 'search_text':
            return { action, summary: record.summary, query: stringField('query'), path: optionalString('path'), caseSensitive: typeof record.caseSensitive === 'boolean' ? record.caseSensitive : undefined };
        case 'write_file':
            return { action, summary: record.summary, path: stringField('path'), content: stringField('content') };
        case 'append_file':
            return { action, summary: record.summary, path: stringField('path'), content: stringField('content') };
        case 'replace_text':
            return { action, summary: record.summary, path: stringField('path'), oldText: stringField('oldText'), newText: stringField('newText'), expectedReplacements: optionalNumber(record.expectedReplacements) };
        case 'delete_file':
            return { action, summary: record.summary, path: stringField('path') };
        case 'run_python': {
            if (!Array.isArray(record.args) || !record.args.every(arg => typeof arg === 'string')) {
                throw new Error('run_python.args must be a string array.');
            }
            let env;
            if (record.env && typeof record.env === 'object' && !Array.isArray(record.env)) {
                env = {};
                for (const [key, val] of Object.entries(record.env)) {
                    if (typeof val === 'string') {
                        env[key] = val;
                    }
                }
            }
            return { action, summary: record.summary, args: record.args, cwd: optionalString('cwd'), timeoutSeconds: optionalNumber(record.timeoutSeconds), env };
        }
        case 'finish':
            return { action, summary: record.summary, finalMessage: stringField('finalMessage') };
        default:
            throw new Error(`Unknown agent action: ${action}`);
    }
}
function optionalNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

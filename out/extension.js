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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const agentController_1 = require("./agentController");
const webviewProvider_1 = require("./webviewProvider");
const { confirmRun } = require('./i18n');
async function activate(context) {
    const controller = new agentController_1.AgentController();
    await controller.initialize();
    const provider = new webviewProvider_1.PythonAgentViewProvider(controller);
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(webviewProvider_1.PythonAgentViewProvider.viewType, provider), vscode.commands.registerCommand('pythonAgent.open', () => provider.reveal()), vscode.commands.registerCommand('pythonAgent.refreshModels', () => provider.refreshModels()), vscode.commands.registerCommand('pythonAgent.resume', async () => { if (await confirmRun()) await controller.resume(); }), vscode.commands.registerCommand('pythonAgent.stop', () => controller.stop()), vscode.commands.registerCommand('pythonAgent.terminateProcesses', () => controller.terminateGuiProcesses()), vscode.commands.registerCommand('pythonAgent.rollback', async () => {
        const answer = await vscode.window.showWarningMessage('Rollback all files changed by the current Python Agent session?', { modal: true }, 'Rollback');
        if (answer === 'Rollback') {
            await controller.rollback();
        }
    }));
    const autoReveal = vscode.workspace.getConfiguration('pythonAgent').get('autoRevealOnStartup', false);
    if (autoReveal && vscode.workspace.workspaceFolders?.length) {
        setTimeout(() => void provider.reveal(), 700);
    }
}
function deactivate() { }

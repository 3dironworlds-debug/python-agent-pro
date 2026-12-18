"use strict";
const vscode = require('vscode');
function language(){return vscode.workspace.getConfiguration('pythonAgent').get('language','en') === 'fa' ? 'fa' : 'en';}
function tr(fa,en){return language()==='fa'?fa:en;}
async function confirmRun(){
 const message=tr('عامل می‌تواند فایل‌ها را تغییر دهد، کد Python را با مجوز حساب شما اجرا کند و محتوای پروژه را به سرور مدل بفرستد. این ابزار sandbox نیست. فقط پروژه مورد اعتماد را اجرا کنید.','The agent can modify files, execute Python with your account permissions, and send project content to the configured model server. This is not a sandbox. Use only a trusted project.');
 return await vscode.window.showWarningMessage(message,{modal:true},'Run agent')==='Run agent';
}
module.exports={language,tr,confirmRun};

"use strict";
const vscode = require('vscode');
function language(){return vscode.workspace.getConfiguration('pythonAgent').get('language','en') === 'fa' ? 'fa' : 'en';}
function tr(fa,en){return language()==='fa'?fa:en;}
async function confirmRun(){
 const message=tr('عامل می‌تواند فایل‌ها را تغییر دهد، کد Python را با مجوز حساب شما اجرا کند و محتوای پروژه را به سرور مدل بفرستد. این ابزار sandbox نیست. فقط پروژه مورد اعتماد را اجرا کنید.','The agent can modify files, execute Python with your account permissions, and send project content to the configured model server. This is not a sandbox. Use only a trusted project.');
 const action=tr('اجرای عامل','Run agent');
 return await vscode.window.showWarningMessage(message,{modal:true},action)===action;
}
async function confirmRollback(){
 const action=tr('بازگردانی','Rollback');
 const message=tr('فایل‌های ثبت‌شده نشست بازگردانی می‌شوند؛ تغییرات دستی پس از پشتیبان‌گیری ممکن است از بین بروند. ابتدا نسخه پشتیبان بگیرید.','Rollback tracked session files? Edits made after the backup may be overwritten. Back up your work first.');
 return await vscode.window.showWarningMessage(message,{modal:true},action)===action;
}
module.exports={language,tr,confirmRun,confirmRollback};

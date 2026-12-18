const {test}=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs/promises'); const os=require('node:os'); const path=require('node:path'); const Module=require('node:module');
let lang='en', trusted=true, permission='Run agent'; const original=Module._load;
Module._load=function(name,...args){if(name==='vscode')return {workspace:{getConfiguration:()=>({get:()=>lang}),get isTrusted(){return trusted},workspaceFolders:[{uri:{scheme:'file',fsPath:os.tmpdir()}}]},window:{showWarningMessage:async()=>permission}};return original.call(this,name,...args)};
const {WorkspaceTools,getWorkspaceRoot}=require('../out/workspaceTools');const {LlamaClient}=require('../out/llamaClient');const {PythonAgentViewProvider}=require('../out/webviewProvider');const {confirmRun}=require('../out/i18n');
async function fixture(t){let root=await fs.mkdtemp(path.join(os.tmpdir(),'agent-test-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return [root,new WorkspaceTools(root,process.env.PYTHON||'python',5000),{sessionId:'test-session',createdFiles:[],modifiedFiles:[],touchedFiles:[]}];}
test('write and rollback modified file',async t=>{let [r,w,s]=await fixture(t);await fs.writeFile(path.join(r,'x.py'),'old');await w.writeFile('x.py','new',s);await w.rollback(s);assert.equal(await fs.readFile(path.join(r,'x.py'),'utf8'),'old')});
test('deleted original is restored',async t=>{let [r,w,s]=await fixture(t);await fs.writeFile(path.join(r,'x.py'),'old');await w.deleteFile('x.py',s);await w.rollback(s);assert.equal(await fs.readFile(path.join(r,'x.py'),'utf8'),'old')});
test('deleted and recreated original is restored',async t=>{let [r,w,s]=await fixture(t);await fs.writeFile(path.join(r,'x.py'),'old');await w.deleteFile('x.py',s);await w.writeFile('x.py','new',s);await w.rollback(s);assert.equal(await fs.readFile(path.join(r,'x.py'),'utf8'),'old')});
test('new file edited under aliases is removed on rollback',async t=>{let [r,w,s]=await fixture(t);await w.writeFile('./x.py','a',s);await w.replaceText('x.py','a','b',1,s);assert.deepEqual(s.createdFiles,['x.py']);assert.deepEqual(s.modifiedFiles,[]);await w.rollback(s);await assert.rejects(fs.stat(path.join(r,'x.py')))});
test('direct traversal and internal state blocked',async t=>{let [r,w,s]=await fixture(t);await assert.rejects(w.writeFile('../x.py','bad',s),/escapes/);await assert.rejects(w.readFile('.vscode/python-agent/session.json'),/Internal/);await assert.rejects(w.writeFile('.git/config.json','bad',s),/Internal/)});
test('direct symbolic link blocked',async t=>{let [r,w,s]=await fixture(t);try{await fs.symlink(os.tmpdir(),path.join(r,'link'),'junction')}catch(e){if(e.code==='EPERM')return t.skip('OS prohibits symlink creation');throw e}await assert.rejects(w.writeFile('link/x.py','bad',s),/Symbolic/)});
test('workspace trust required',()=>{trusted=false;assert.throws(getWorkspaceRoot,/Trust/);trusted=true;assert.equal(getWorkspaceRoot(),os.tmpdir())});
test('consent required by dialog helper',async()=>{permission=undefined;assert.equal(await confirmRun(),false);permission='Run agent';assert.equal(await confirmRun(),true)});
test('English and Persian webview generated',()=>{let v=new PythonAgentViewProvider({onDidChange(){}});lang='en';let en=v.getHtml({cspSource:'mock'});assert.match(en,/lang="en" dir="ltr"/);assert.match(en,/Start project/);lang='fa';let fa=v.getHtml({cspSource:'mock'});assert.match(fa,/lang="fa" dir="rtl"/);assert.match(fa,/شروع پروژه/);lang='en'});
test('normalizes OpenAI-compatible base URL',()=>{assert.equal(new LlamaClient('http://127.0.0.1:8080/v1/',500,100).normalizedEndpoint(),'http://127.0.0.1:8080')});
test('actual harmless Python subprocess',async t=>{let [r,w]=await fixture(t);let result=await w.runPython(['-c','print(42)']);assert.equal(result.exitCode,0);assert.match(result.stdout,/42/)});
test('blocks nonlocal destinations, credentials and unexpected paths',()=>{
  for(const endpoint of ['https://example.com','http://192.168.1.1:8080','file:///tmp','http://localhost@evil.example','http://user:pass@localhost','http://localhost/api','http://localhost/?secret=1','http://localhost/#fragment']){
    assert.throws(()=>new LlamaClient(endpoint,500,100).normalizedEndpoint(),/endpoint/i);
  }
  for(const endpoint of ['http://localhost:8080/v1','http://[::1]:8080/','https://127.0.0.1:443']){
    assert.match(new LlamaClient(endpoint,500,100).normalizedEndpoint(),/^https?:/);
  }
});
const http = require('node:http');
async function serverFixture(t, fn) {
  const server=http.createServer(fn);
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve)}));
  return 'http://127.0.0.1:'+server.address().port;
}
test('real loopback model list and completion (mock server)',async t=>{
  const url=await serverFixture(t,(req,res)=>{
    res.setHeader('content-type','application/json');
    if(req.url==='/v1/models')res.end(JSON.stringify({data:[{id:'test-model'}]}));
    else res.end(JSON.stringify({choices:[{message:{content:'hello'}}]}));
  });
  const client=new LlamaClient(url,2000,100);
  assert.equal((await client.listModels())[0].id,'test-model');
  assert.equal(await client.complete('test-model',[],100,0), 'hello');
});
test('refuses redirects without forwarding a request',async t=>{
  let reached=false;
  const url=await serverFixture(t,(req,res)=>{
    if(req.url==='/redirected'){reached=true;res.end('{}');return;}
    res.writeHead(302,{Location:'/redirected'});res.end();
  });
  await assert.rejects(new LlamaClient(url,2000,100).listModels());
  assert.equal(reached,false);
});
test('request timeout includes unfinished response body',async t=>{
  const url=await serverFixture(t,(_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.write('{"data":[');});
  await assert.rejects(new LlamaClient(url,200,100).listModels());
});
test('already cancelled request sends no HTTP request',async t=>{
  let reached=false;const url=await serverFixture(t,(_req,res)=>{reached=true;res.end('{}');});
  const controller=new AbortController();controller.abort();
  await assert.rejects(new LlamaClient(url,1000,100).listModels(controller.signal));
  assert.equal(reached,false);
});
test('sensitive files hidden from listing and search, rejected by direct tools',async t=>{
  let [r,w,s]=await fixture(t);
  await fs.mkdir(path.join(r,'.ssh'));await fs.writeFile(path.join(r,'.ssh','secret.txt'),'test marker');
  for(const name of ['.env','.env.local','credentials.json','.npmrc','private.pem','example.sqlite']) {
    await fs.writeFile(path.join(r,name),'test marker');
    await assert.rejects(w.readFile(name),/Sensitive/);
    await assert.rejects(w.writeFile(name,'changed',s),/Sensitive/);
  }
  await fs.writeFile(path.join(r,'app.py'),'# test marker');
  const found=await w.searchText('test marker');
  assert.match(found,/app.py/); assert.doesNotMatch(found,/\.env|\.ssh|credentials|npmrc|private.pem|sqlite/);
  let tree=await w.projectTree();assert.match(tree,/app.py/);assert.doesNotMatch(tree,/\.env|\.ssh|credentials|npmrc|private.pem|sqlite/);
});
test('direct special paths and hard links rejected',async t=>{
  let [r,w,s]=await fixture(t);
  assert.throws(()=>w.resolveInside('test.py:private'),/Invalid/);
  await fs.writeFile(path.join(r,'source.py'),'original');
  try{await fs.link(path.join(r,'source.py'),path.join(r,'alias.py'))}catch(e){if(['EPERM','ENOTSUP','EACCES'].includes(e.code))return t.skip('hard links unsupported');throw e}
  await assert.rejects(w.writeFile('alias.py','new',s),/hard links/);
  assert.equal(await fs.readFile(path.join(r,'source.py'),'utf8'),'original');
});
test('missing backup blocks rollback before deletion',async t=>{
  let [r,w,s]=await fixture(t); await w.writeFile('new.py','new',s);
  s.modifiedFiles.push('missing.py');
  await assert.rejects(w.rollback(s)); assert.equal(await fs.readFile(path.join(r,'new.py'),'utf8'),'new');
});
const {AgentController}=require('../out/agentController');
test('overlapping agent operations and rollback rejected',async()=>{
  const controller=new AgentController();let release;
  const first=controller.exclusive(()=>new Promise(resolve=>{release=resolve}),true);
  await assert.rejects(controller.start('test','model'),/already running/);
  await assert.rejects(controller.resume(),/already running/);
  await assert.rejects(controller.rollback(),/already running/);
  release();await first;assert.equal(controller.busy,false);
});
test('session state refuses directory symlink',async t=>{
  let [r]=await fixture(t); const controller=new AgentController();
  try{await fs.symlink(os.tmpdir(),path.join(r,'.vscode'),'junction')}catch(e){if(e.code==='EPERM')return t.skip('OS prohibits symlink creation');throw e}
  assert.throws(()=>controller.stateFile(r,'session.json'),/Symbolic/);
  assert.equal(await controller.loadState(r),undefined);
});
test('Persian run and rollback consent buttons use the selected language',async()=>{
  const {confirmRollback}=require('../out/i18n');lang='fa';
  try{permission='Run agent';assert.equal(await confirmRun(),false);
    permission='اجرای عامل';assert.equal(await confirmRun(),true);
    permission='بازگردانی';assert.equal(await confirmRollback(),true);
    permission=undefined;assert.equal(await confirmRollback(),false);
  }finally{lang='en';permission='Run agent'}
});
test('pre-cancelled Python cannot execute',async t=>{
  const [r,w]=await fixture(t);const controller=new AbortController();controller.abort();
  await assert.rejects(w.runPython(['-c','open("should-not-exist","w").close()'],'.',undefined,undefined,controller.signal),/cancelled/);
  await assert.rejects(fs.stat(path.join(r,'should-not-exist')));
});

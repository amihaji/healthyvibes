const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),p=require('node:path');
function installer(t){
  const tmp=fs.mkdtempSync(p.join(os.tmpdir(),'hv-source-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  fs.mkdirSync(p.join(tmp,'installer'));fs.mkdirSync(p.join(tmp,'apps-script'));
  fs.copyFileSync(p.join(__dirname,'../installer/install.cjs'),p.join(tmp,'installer/install.cjs'));
  for(const rel of ['index.html','apps-script/Store.gs','apps-script/Schema.gs','apps-script/appsscript.json','apps-script/Fresh.gs','js/config.js']){
    fs.mkdirSync(p.dirname(p.join(tmp,rel)),{recursive:true});
    fs.writeFileSync(p.join(tmp,rel),'after');
  }
  return require(p.join(tmp,'installer/install.cjs'));
}
function mock(t){
  const tmp=fs.mkdtempSync(p.join(os.tmpdir(),'hv-test-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const root=p.join(tmp,'Aplikasi lokal');
  for(const rel of ['index.html','.git/HEAD','.github/workflows/local.yml','.env','apps-script/Store.gs','apps-script/Schema.gs','apps-script/appsscript.json','js/config.js','.clasp.json']){
    const file=p.join(root,rel);
    fs.mkdirSync(p.dirname(file),{recursive:true});
    fs.writeFileSync(file,rel==='.clasp.json'?JSON.stringify({scriptId:'x'.repeat(40),rootDir:'apps-script'}):rel==='js/config.js'?'https://script.google.com/macros/s/mock/exec':'before');
  }
  return root;
}
test('Installer menjaga Git, workflow, URL dan konfigurasi, lalu rollback',t=>{
  const {install,rollback,config}=installer(t);
  const root=mock(t), cfg=config(root);
  const backup=install(root,()=>{});
  assert.deepEqual(config(root),cfg);
  for(const rel of ['.git/HEAD','.github/workflows/local.yml','.env'])assert.equal(fs.readFileSync(p.join(root,rel),'utf8'),'before');
  assert.ok(fs.existsSync(p.join(root,'apps-script/Fresh.gs')));
  rollback(root,backup);
  assert.equal(fs.readFileSync(p.join(root,'apps-script/Store.gs'),'utf8'),'before');
  assert.equal(fs.existsSync(p.join(root,'apps-script/Fresh.gs')),false);
});
test('Installer membatalkan salinan jika tes gagal dan menolak konfigurasi tidak valid',t=>{
  const {install,rollback,config}=installer(t);
  const root=mock(t);
  assert.throws(()=>install(root,()=>{throw Error('simulasi')}),/simulasi/);
  assert.equal(fs.readFileSync(p.join(root,'index.html'),'utf8'),'before');
  fs.writeFileSync(p.join(root,'.clasp.json'),'{}');
  assert.throws(()=>config(root),/scriptId/);
});

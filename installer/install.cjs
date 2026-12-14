'use strict';
// Semua operasi berkas dibatasi ke paket terverifikasi dan direktori aplikasi pilihan.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const readline=require('node:readline/promises');
const src=path.resolve(__dirname,'..');
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const json=file=>JSON.parse(read(file));
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function ensure(ok,msg){if(!ok) throw Error(msg)}
function copy(a,b){
  fs.mkdirSync(path.dirname(b),{recursive:true});
  fs.copyFileSync(a,b);
  ensure(hash(a)===hash(b),'Salinan berbeda: '+b);
}
function list(dir,prefix=''){
  return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
    if (/^(\.git|node_modules|\.env.*|\.clasprc.*|credentials.*|client_secret.*)$/i.test(e.name)) return [];
    ensure(!e.isSymbolicLink(),'Periksa tautan folder: '+e.name);
    return e.isDirectory()?list(path.join(dir,e.name),prefix+e.name+'/'):[prefix+e.name];
  });
}
function safe(root,rel){
  ensure(/^[^:\\]+$/.test(rel) && rel.split('/').every(s=>s && !['.','..','.git','node_modules'].includes(s.toLowerCase())),'Nama file tidak aman');
  let file=root;
  for(const part of rel.split('/')){
    file=path.join(file,part);
    if(fs.existsSync(file)) ensure(!fs.lstatSync(file).isSymbolicLink(),'Tautan tidak didukung: '+file);
  }
  return file;
}
function run(cwd,cmd,args,extra={}){
  const r=spawnSync(cmd,args,{cwd,stdio:'inherit',...extra});
  ensure(!r.error && r.status===0,'Gagal menjalankan '+path.basename(cmd)+' '+args.join(' ')+'. Periksa pesan di atas.');
}
function test(root){
  const files=fs.readdirSync(path.join(root,'tests')).filter(n=>n.endsWith('.test.cjs')).map(n=>'tests/'+n);
  ensure(files.length>=6,'File tes tidak lengkap.');
  for(const rel of list(path.join(root,'js')).filter(n=>n.endsWith('.js'))) run(root,process.execPath,['--check','js/'+rel]);
  const vm=require('node:vm');
  const gs=list(path.join(root,'apps-script')).filter(n=>n.endsWith('.gs'));
  new vm.Script(gs.map(n=>read(path.join(root,'apps-script',n))).join('\n;\n'));
  json(path.join(root,'apps-script/appsscript.json'));
  run(root,process.execPath,['--test',...files]);
}
function config(root){
  const cfg=json(safe(root,'.clasp.json'));
  ensure(/^[\w-]{20,}$/.test(cfg.scriptId) && !cfg.scriptId.includes('ISI_SCRIPT') && /^([.]\/)?apps-script\/?$/.test(cfg.rootDir),'Periksa scriptId dan rootDir apps-script di .clasp.json.');
  for(const file of ['index.html','apps-script/Store.gs','apps-script/Schema.gs','apps-script/appsscript.json','js/config.js']) ensure(fs.existsSync(safe(root,file)),'Folder salah atau file hilang: '+file);
  const api=read(safe(root,'js/config.js')).match(/https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec/);
  ensure(api,'URL API /exec tidak ditemukan.');
  return {id:cfg.scriptId,url:api[0]};
}
function rollback(root,dir){
  const m=json(path.join(dir,'restore.json'));
  ensure(m.root===root && path.dirname(dir)===path.dirname(root) && path.basename(dir).startsWith('HV-backup-'),'Backup bukan milik folder ini.');
  for(const item of m.files){
    const dst=safe(root,item.rel);
    if(fs.existsSync(dst)) ensure([item.current,item.before].includes(hash(dst)),'File sudah diubah. Amankan perubahan sebelum rollback: '+dst);
    if(item.before) ensure(hash(safe(dir,item.rel))===item.before,'Backup rusak: '+item.rel);
  }
  for(const item of m.files){
    const dst=safe(root,item.rel);
    if(item.before) copy(safe(dir,item.rel),dst);
    else if(fs.existsSync(dst)) fs.unlinkSync(dst);
  }
  console.log('Source lokal dipulihkan. Jika sudah push, ikuti ROLLBACK.md untuk Google.');
}
function install(root,verify=test){
  config(root);
  const files=list(src).filter(rel=>!['js/config.js','.clasp.json','.gitignore','.gitattributes'].includes(rel)&&!rel.startsWith('.github/'));
  for(const file of list(path.join(root,'apps-script')).filter(n=>/\.(gs|js|html|json)$/i.test(n)))
    ensure(files.includes('apps-script/'+file),'Ada backend tambahan. Periksa dahulu: '+file);
  const dir=path.join(path.dirname(root),'HV-backup-'+Date.now());
  fs.mkdirSync(dir);
  console.log('Backup privat di '+dir);
  for(const rel of list(root)) copy(safe(root,rel),safe(dir,rel));
  const plan=files.map(rel=>({rel,current:hash(safe(src,rel)),before:fs.existsSync(safe(dir,rel))?hash(safe(dir,rel)):null}));
  fs.writeFileSync(path.join(dir,'restore.json'),JSON.stringify({root,files:plan}),{flag:'wx'});
  try{
    for(const rel of files) copy(safe(src,rel),safe(root,rel));
    verify(root);
  } catch(error){
    console.error('Pemasangan gagal. Mengembalikan file lokal.');
    rollback(root,dir);
    throw error;
  }
  return dir;
}
async function main(){
  ensure(Number(process.versions.node.split('.')[0])>=22,'Gunakan Node.js 22 atau lebih baru.');
  const rl=readline.createInterface({input:process.stdin,output:process.stdout});
  const ask=async msg=>(await rl.question(msg+' ')).trim().replace(/^"|"$/g,'');
  try{
    const home=process.env.HV_HOME||process.cwd();
    const guess=[home,path.join(home,'healthyvibes'),path.dirname(home)].find(p=>fs.existsSync(path.join(p,'.clasp.json')));
    const answer=await ask('Folder Healthy Vibes yang sudah ada'+(guess?' [Enter = '+guess+']':'')+'?');
    ensure(answer||guess,'Lokasi belum diisi.');
    const root=fs.realpathSync(answer||guess);
    ensure(root!==src && !root.startsWith(src+path.sep) && root!==path.dirname(root),'Pilih folder aplikasi lama.');
    const mode=await ask('Enter untuk pasang E2, atau ketik ROLLBACK untuk memulihkan source.');
    if(mode==='ROLLBACK'){
      const dir=fs.realpathSync(await ask('Lokasi folder HV-backup yang dibuat installer?'));
      rollback(root,dir);return;
    }
    ensure(!mode,'Pilihan tidak dikenal.');
    const cfg=config(root);
    console.log('Proyek Google '+cfg.id+'\nURL tetap '+cfg.url);
    run(root,'where.exe',['clasp']);
    const clasp=args=>run(root,process.env.ComSpec||'cmd.exe',['/d','/c','clasp',...args]);
    clasp(['--version']);
    test(src);
    const dir=install(root);
    console.log('Instalasi lokal dan tes selesai. Simpan lokasi backup '+dir);
    console.log('Periksa tujuan Google dan daftar file. Pastikan perubahan di editor Google sudah dicadangkan.');
    clasp(['status']);
    if(await ask('Ketik PUSH untuk menyinkronkan source ke editor Google. Enter untuk selesai lokal.')!=='PUSH') return;
    clasp(['push']);
    const editor='https://script.google.com/home/projects/'+cfg.id+'/edit';
    console.log('Buka '+editor+'\nProject Settings > Script Properties. Pertahankan SECURITY_KEY dan FONNTE_TOKEN. Isi INITIAL_ADMIN_USERNAME dan INITIAL_ADMIN_PASSWORD (minimal 12 karakter).');
    console.log('Editor > pilih installFreshE2 > Run. Periksa izin Google dan setujui jika sesuai. Lalu jalankan checkFreshE2 dan runRuleTests. Jika gagal, jangan deploy.');
    console.log('Untuk merilis setelah uji dan persetujuan Anda: Deploy > Manage deployments > pilih deployment dengan URL di atas > Edit > New version > Deploy. Jangan buat deployment baru.');
    console.log('Belum ada deployment otomatis. Tidak ada git push. Baca PANDUAN-E2.0.md dan ROLLBACK.md.');
    spawnSync('explorer.exe',[editor]);
  }finally{rl.close()}
}
module.exports={install,rollback,test,config};
if(require.main===module) main().catch(e=>{console.error('STOP: '+e.message+'\nPeriksa Node, lokasi, akun clasp login dan izin. Jika push gagal, source lokal yang lulus tes tetap tersedia.');process.exitCode=1});

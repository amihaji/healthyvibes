@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Healthy Vibes E.2.0
set "HV_HOME=%~dp0"
set "HV_ZIP=%~dp0Healthy_Vibes_E2.0_Database_Optimization.zip"
set "HV_SHA=9a0145ab7ffaa0bc4edd4f116df60a1e57fd34818ebff5ba3af9f56bdc6cea2a"
set "HV_WORK=%TEMP%\HealthyVibes-%RANDOM%-%RANDOM%-%RANDOM%"
echo Healthy Vibes E.2.0 - Instalasi dan rollback
if not exist "%HV_ZIP%" (
 echo STOP: letakkan ZIP asli dan INSTALL-E2-R01.bat di folder yang sama. Periksa nama ZIP.
 goto fail
)
where.exe node.exe >nul 2>&1
if errorlevel 1 (
 echo STOP: pasang Node.js 22 atau lebih baru.
 goto fail
)
powershell.exe -NoLogo -NoProfile -Command "$ErrorActionPreference='Stop';try {if ((Get-FileHash -LiteralPath $env:HV_ZIP -Algorithm SHA256).Hash -ne $env:HV_SHA) {throw 'ZIP berbeda atau rusak. Unduh ulang pasangan ZIP dan BAT.'}; if (Test-Path -LiteralPath $env:HV_WORK) {throw 'Folder sementara sudah ada. Coba kembali.'}; Expand-Archive -LiteralPath $env:HV_ZIP -DestinationPath $env:HV_WORK } catch { Write-Host $_.Exception.Message;exit 1 }"
if errorlevel 1 goto fail
set "HV_SELF=%~f0"
node.exe -e "const f=require('fs'),p=require('path'),s=f.readFileSync(process.env.HV_SELF,'utf8');f.writeFileSync(p.join(process.env.HV_WORK,'r1.cjs'),s.slice(s.lastIndexOf('//HV-R01-START')))"
if errorlevel 1 goto fail
node.exe "%HV_WORK%\r1.cjs"
set "HV_RC=%ERRORLEVEL%"
powershell.exe -NoProfile -Command "Remove-Item -LiteralPath $env:HV_WORK -Recurse -Force -ErrorAction SilentlyContinue"
if not "%HV_RC%"=="0" goto fail
echo Proses selesai sesuai pilihan. Deployment Google tetap manual.
pause
exit /b 0
:fail
echo Proses dihentikan. Jangan deploy sebelum kesalahan diatasi.
pause
exit /b 1

//HV-R01-START
const fs=require('node:fs'),p=require('node:path'),{spawnSync}=require('node:child_process');
const api=require('./healthyvibes/installer/install.cjs');
function exec(cwd,cmd,args,quiet=false){
  const r=spawnSync(cmd,args,{cwd,encoding:'utf8',stdio:quiet?'pipe':'inherit'});
  if(r.status!==0)throw Error('Gagal menjalankan '+p.basename(cmd)+' '+args.join(' ')+'. Periksa pesan sebelumnya.');
  return quiet?r.stdout.trim():'';
}
function npm(args,quiet=false){
  return exec(__dirname,process.env.ComSpec||'cmd.exe',['/d','/c','npm.cmd',...args],quiet);
}
function locate(root){
  const dirs=[p.join(root,'node_modules'),p.join(p.dirname(process.execPath),'node_modules')];
  if(process.env.APPDATA) dirs.push(p.join(process.env.APPDATA,'npm','node_modules'));
  try{dirs.push(npm(['root','-g'],true))}catch{}
  dirs.push(p.join(__dirname,'cli','node_modules'));
  for(const dir of dirs){
    if(!dir||!p.isAbsolute(dir))continue;
    const folder=p.join(dir,'@google','clasp'),file=p.join(folder,'package.json');
    if(!fs.existsSync(file))continue;
    const pkg=JSON.parse(fs.readFileSync(file,'utf8'));
    const bin=typeof pkg.bin==='string'?pkg.bin:pkg.bin?.clasp;
    if(pkg.name==='@google/clasp'&&bin&&fs.existsSync(p.resolve(folder,bin)))return p.resolve(folder,bin);
  }
}
async function nested(root,ask){
  const sub=p.join(root,'healthyvibes');
  if(!fs.existsSync(sub))return;
  console.log('Ditemukan folder tambahan: '+sub);
  if(!fs.statSync(sub).isDirectory()||fs.lstatSync(sub).isSymbolicLink()||exec(root,'git',['ls-files','--','healthyvibes'],true))
    throw Error('Folder terkait Git atau tautan. Tidak dipindahkan.');
  const dest=p.join(p.dirname(root),'HV-folder-terpisah-'+Date.now());
  console.log('Periksa isi folder tambahan. Jika ini salinan yang tidak sengaja diekstrak, folder beserta semua file akan dipindahkan ke '+dest);
  if(await ask('Ketik PINDAH untuk menyimpan folder tambahan di luar repo, atau Enter untuk berhenti.')!=='PINDAH')throw Error('Dibatalkan. Folder tidak diubah.');
  if(fs.existsSync(dest))throw Error('Tujuan sudah ada.');
  fs.renameSync(sub,dest);
  console.log('Tersimpan di '+dest);
}
async function main(){
 const rl=require('node:readline/promises').createInterface({input:process.stdin,output:process.stdout});
 const ask=async q=>(await rl.question(q+' ')).trim().replace(/^"|"$/g,'');
 try{
  if(+process.versions.node.split('.')[0]<22)throw Error('Perlu Node.js 22 atau lebih baru.');
  const home=process.env.HV_HOME;
  const guess=[home,'E:/PROJECT GITHUB/healthyvibes',p.join(home,'healthyvibes')].find(d=>fs.existsSync(p.join(d,'.clasp.json')));
  const answer=await ask('Folder aplikasi lama'+(guess?' [Enter = '+guess+']':'')+'?');
  if(!answer&&!guess)throw Error('Lokasi belum diisi.');
  const root=fs.realpathSync(answer||guess);
  const mode=await ask('Enter = pasang dan tes. ROLLBACK = pulihkan source.');
  if(mode==='ROLLBACK'){api.rollback(root,fs.realpathSync(await ask('Lokasi HV-backup?')));return}
  if(mode)throw Error('Pilihan tidak dikenal.');
  const cfg=api.config(root);
  console.log('Tujuan: '+root+'\nURL tetap '+cfg.url);
  api.test(p.join(__dirname,'healthyvibes'));
  await nested(root,ask);
  const backup=api.install(root);
  console.log('TES LOKAL LULUS. Backup: '+backup+'\nBelum ada push atau deploy.');
  exec(root,process.execPath,['--test','tests/frontend-api.test.cjs','tests/accounts.test.cjs','tests/legacy-orders.test.cjs']);
  let cli=locate(root);
  if(!cli){
    if(await ask('Clasp belum ditemukan. Ketik CLASP untuk memasang @google/clasp sementara lewat npm. Enter selesai lokal.')!=='CLASP')return;
    npm(['install','--prefix','cli','--no-audit','--no-fund','@google/clasp']);
    cli=locate(root);
  }
  if(!cli)throw Error('Clasp belum tersedia. Periksa npm.');
  const clasp=(...args)=>exec(root,process.execPath,[cli,...args]);
  console.log('Clasp: '+cli);
  clasp('--version');
  if(await ask('Jika belum terhubung ke akun Google, ketik LOGIN. Jika sudah, tekan Enter.')==='LOGIN')clasp('login');
  clasp('status');
  console.log('Periksa project '+cfg.id+' dan daftar file termasuk Fresh.gs. Cadangkan edit yang hanya ada di Google.');
  if(await ask('Ketik PUSH untuk memperbarui editor Apps Script. Enter untuk selesai lokal.')!=='PUSH')return;
  clasp('push');
  const url='https://script.google.com/home/projects/'+cfg.id+'/edit';
  console.log('Buka '+url+'\nProject Settings > Script Properties. Pertahankan SECURITY_KEY dan FONNTE_TOKEN. Isi INITIAL_ADMIN_USERNAME dan INITIAL_ADMIN_PASSWORD minimal 12 karakter.\nJalankan installFreshE2, checkFreshE2 lalu runRuleTests. Jika gagal jangan deploy. Lihat PANDUAN-E2.0.md. Untuk rilis gunakan Edit pada deployment lama agar URL tetap.');
  spawnSync('explorer.exe',[url]);
 }finally{rl.close()}
}
module.exports={locate,nested};
if(require.main===module)main().catch(e=>{console.error('STOP: '+e.message+'\nTidak ada git push atau deployment otomatis.');process.exitCode=1});

@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
if not exist ".clasp.example.json" if exist "healthyvibes\.clasp.example.json" cd /d "healthyvibes"
if not exist ".clasp.example.json" goto missing
if not exist "apps-script\DatabaseMigration.gs" goto missing
where node.exe >nul 2>&1
if errorlevel 1 goto node_missing
where clasp >nul 2>&1
if errorlevel 1 goto clasp_missing

echo Healthy Vibes E2.0 - Upload source ke project staging
echo Gunakan Script ID dari Project Settings project staging baru.
set "HV_E2_STAGE_ID="
set /p "HV_E2_STAGE_ID=Tempel Script ID staging: "
node -e "const fs=require('fs'), id=(process.env.HV_E2_STAGE_ID||'').trim(); const fail=(msg)=>{console.error(msg);process.exit(1);}; if(!/^[A-Za-z0-9_-]{20,200}$/.test(id))fail('Script ID staging tidak valid.'); if(require('crypto').createHash('sha256').update(id).digest('hex')==='c5812cfe51ff8389dd60c9371cf252ed175ec942a9e66cbb46651760367bbaf3')fail('Script ID E.1.6 terdaftar sebagai produksi. Upload dihentikan.'); const cfg=JSON.parse(fs.readFileSync('.clasp.example.json','utf8')); if(cfg.rootDir!=='apps-script')fail('Folder source pada template tidak sesuai.'); cfg.scriptId=id; if(fs.existsSync('.clasp.json')){const old=JSON.parse(fs.readFileSync('.clasp.json','utf8')); if(old.scriptId!==id||old.rootDir!==cfg.rootDir)fail('.clasp.json menunjuk ke project atau folder lain. Gunakan folder ekstrak baru.'); } fs.writeFileSync('.clasp.json',JSON.stringify(cfg,null,2)+'\n');"
if errorlevel 1 goto failed

call clasp push
if errorlevel 1 goto push_failed

echo.
echo Upload source selesai.
echo Lanjutkan dari editor Apps Script staging sesuai PANDUAN-E2.0.md.
echo Jalankan installHealthyVibes untuk database uji kosong.
echo Isi dua Script Properties staging, lalu jalankan verifikasi dan migrasi.
echo Deploy web app staging dan isi URL /exec ke js/config.js.
popd
pause
exit /b 0

:missing
echo Taruh file BAT di folder healthyvibes hasil ekstrak atau tepat di sebelah folder tersebut.
goto failed
:node_missing
echo Node.js belum tersedia di PATH. Buka kembali terminal setelah memasang Node.js.
goto failed
:clasp_missing
echo clasp belum tersedia di PATH. Pasang dan login clasp terlebih dahulu.
goto failed
:push_failed
echo Upload belum terkonfirmasi. Periksa pesan clasp di atas.
echo Jika diminta login, jalankan clasp login lalu ulangi batch ini.
:failed
popd
pause
exit /b 1

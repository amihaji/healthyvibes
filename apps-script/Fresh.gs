// Hanya panggilan editor. Layout baru dipublikasikan setelah semua validasi.
function installFreshE2() {
  requireSetupAccess_();
  const props = PropertiesService.getScriptProperties();
  if (!databaseLayout_().fresh) {
    if (!String(props.getProperty('FONNTE_TOKEN') || '').trim()) throw new Error('Isi FONNTE_TOKEN di Script Properties.');
    frontendOrigins_();
    verifyAuthRuntime_();
  }
  return withLock_(function () {
    const previous = props.getProperty('HV_DATABASE_LAYOUT');
    const current = databaseLayout_();
    if (current.fresh) {
      validateFresh_();
      return showFresh_(current);
    }
    const username = username_(props.getProperty('INITIAL_ADMIN_USERNAME'));
    const password = password_(props.getProperty('INITIAL_ADMIN_PASSWORD') || '');
    if (password.length < 12 || password.toLowerCase() === username.toLowerCase())
      throw new Error('Gunakan password sementara unik minimal 12 karakter.');
    const passwordHash = bcrypt_().hashSync(password,12);
    const root = DriveApp.createFolder('Healthy Vibes E2 ' + now_().replace(/[:.]/g,'-'));
    const folders = {};
    ['PRODUK','INVOICE','STRUK','TANDATERIMA','BACKUP','ARSIP'].forEach(k=>{
      folders[k] = root.createFolder(k).getId();
    });
    const books = ['dbHealthyVibes','dbTranslog'].map(name=>{
      const db = SpreadsheetApp.create(name);
      DriveApp.getFileById(db.getId()).moveTo(root);
      db.setSpreadsheetTimeZone('Asia/Makassar');
      db.setSpreadsheetLocale('id_ID');
      return db;
    });
    const layout = {fresh:true, mainId:books[0].getId(), logId:books[1].getId(), rootId:root.getId(), folders};
    useFreshSchema_();
    hvDbOperation_.layout = layout;
    books.forEach((db,index)=>{
      hvDbOperation_.books[db.getId()] = db;
      Object.keys(HV_SCHEMA).filter(n=>HV_LOG_TABLES.includes(n)===!!index).forEach((name,i)=>{
        const sheet = i ? db.insertSheet(name) : db.getSheets()[0].setName(name);
        const headers = HV_SCHEMA[name];
        const width = sheet.getMaxColumns();
        if (width<headers.length) sheet.insertColumnsAfter(width,headers.length-width);
        sheet.getRange(1,1,1,headers.length).setValues([headers]);
        sheet.setFrozenRows(1);
      });
    });
    const counters = {};
    Object.keys(HV_SCHEMA).forEach(name=>{counters['HV_SEQ_'+layout.mainId+'_'+name]='100000';});
    props.setProperties(counters);
    const keys = Object.keys(HV_DEFAULTS), ids=allocateIds_('Settings',keys.length);
    batchAppend_('Settings',keys.map((key,i)=>({key,value:HV_DEFAULTS[key],id:ids[i]})));
    append_('Users',{username,name:'Admin Healthy Vibes',passwordHash,role:'Admin',active:true,
      mustChangePassword:true,version:1,updatedAt:now_()});
    audit_({id:'SYSTEM'},'INSTALL_E2','E2','Database baru siap diuji.');
    SpreadsheetApp.flush();
    validateFresh_();
    if (settings_().ordersEnabled !== 'false' || rows_('Users')[0].passwordHash !== passwordHash)
      throw new Error('Validasi data awal gagal.');
    const result = showFresh_(layout);
    props.setProperty('HV_E2_ROLLBACK', JSON.stringify({target:layout.mainId, previous}));
    props.deleteProperty('INITIAL_ADMIN_PASSWORD');
    props.deleteProperty('INITIAL_ADMIN_USERNAME');
    hvDbOperation_.dirty = false;
    props.setProperty('HV_DATABASE_LAYOUT', JSON.stringify(layout));
    return result;
  });
}

function showFresh_(layout) {
  const info = {databaseUrl:database_().getUrl(),logUrl:database_('AuditLog').getUrl(),
    driveUrl:'https://drive.google.com/drive/folders/'+layout.rootId};
  console.info(JSON.stringify(info));
  return info;
}

function validateFresh_() {
  if (!fresh_() || database_().getSheets().length !== (databaseLayout_().r04 ? 20 : 21) || database_('AuditLog').getSheets().length !== 2)
    throw new Error('Susunan database utama dan log tidak sesuai.');
  const report = inspectDatabaseTables_(databaseSheet_,true);
  Object.keys(report).forEach(name=>{
    const missing = report[name].missingReferenceKeys || {};
    if (Object.keys(missing).some(key=>missing[key])) throw new Error('Relasi putus di '+name+' ('+Object.keys(missing).filter(k=>missing[k]).map(k=>k+' = '+missing[k]).join(', ')+')');
  });
  if (!rows_('Users').some(u=>u.role==='Admin' && active_(u.active))) throw new Error('Admin belum aktif.');
  const pools = {};
  ['PreorderCapacity','ReadyStock'].forEach(name=>{ pools[name]=new Map(rows_(name).map(r=>[r.id,r.productId])); });
  const types = new Map(rows_('Orders').map(r=>[r.id,r.type]));
  rows_('StockLedger').forEach(row=>{
    const pool=types.get(row.orderId)==='PREORDER'?'PreorderCapacity':'ReadyStock';
    if (pool!==row.poolTable || pools[pool].get(row.poolId)!==row.productId) throw new Error('Relasi stok terputus.');
  });
  const config = settings_();
  if (Object.keys(HV_DEFAULTS).some(k=>!(k in config))) throw new Error('Pengaturan belum lengkap.');
  return report;
}

function checkFreshE2() {
  requireSetupAccess_();
  return withLock_(()=>{ const report=validateFresh_(); console.info(JSON.stringify(report)); return report; });
}

function rollbackFreshE2() {
  requireSetupAccess_();
  return withLock_(()=>{
    const props=PropertiesService.getScriptProperties();
    const saved=JSON.parse(props.getProperty('HV_E2_ROLLBACK') || '{}');
    if (!fresh_() || saved.target!==databaseLayout_().mainId || props.getProperty('CONFIRM_ROLLBACK')!=='ROLLBACK E2')
      throw new Error('Periksa layout dan isi CONFIRM_ROLLBACK dengan ROLLBACK E2.');
    props.setProperty('HV_E2_INACTIVE',props.getProperty('HV_DATABASE_LAYOUT'));
    props.deleteProperty('CONFIRM_ROLLBACK');
    if (saved.previous) props.setProperty('HV_DATABASE_LAYOUT',saved.previous);
    else props.deleteProperty('HV_DATABASE_LAYOUT');
    return 'Layout dikembalikan. Kedua database baru tetap tersimpan.';
  });
}

// Arsipkan awalan log berumur 180 hari. Salinan diperiksa sebelum pemangkasan.
function archiveAuditE2() {
  requireSetupAccess_();
  return withLock_(()=>{
    if (!fresh_()) throw new Error('Perlu database E2.');
    const sheet=databaseSheet_('AuditLog');
    const width=HV_SCHEMA.AuditLog.length;
    const cutoff=Date.now()-180*86400000;
    const rows=rows_('AuditLog');
    let count=0;
    while (count<rows.length && Date.parse(rows[count].createdAt)<cutoff) count++;
    if (!count) return 0;
    const archive=SpreadsheetApp.create('Arsip AuditLog '+now_().replace(/[:.]/g,'-'));
    DriveApp.getFileById(archive.getId()).moveTo(folder_('ARSIP'));
    const copy=sheet.copyTo(archive);
    SpreadsheetApp.flush();
    verifyDatabaseCopy_(sheet,copy,width);
    sheet.deleteRows(2,count);
    forgetRows_('AuditLog');
    audit_({id:'SYSTEM'},'ARCHIVE',archive.getId(),String(count));
    return count;
  });
}

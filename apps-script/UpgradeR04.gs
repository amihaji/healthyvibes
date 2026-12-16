// E2 R04. Semua perubahan transaksi dilakukan di dalam script lock yang sama.
const R04_REMOVED = ['cancelRequestedAt','cancelReason','cancelledAt','cancelledBy','refundAmount','refundDueAt','refundStatus'];

function schemaR04_() {
  HV_SCHEMA.Orders = HV_SCHEMA.Orders.filter(k=>!R04_REMOVED.includes(k));
  delete HV_SCHEMA.Refunds;
  delete HV_DATABASE_RELATIONS.Refunds;
}

function deadlineR04_(o) {
  if (o.paymentMethod === 'PICKUP_CASH') return '';
  if (o.paymentDeadline) return o.paymentDeadline;
  if (o.type !== 'DIRECT' || !['TRANSFER','QRIS'].includes(o.paymentMethod)) return '';
  const at = Date.parse(o.date+'T'+o.time+':00+08:00');
  return Number.isFinite(at) ? new Date(at).toISOString() : '';
}

// Bukti yang belum diperiksa harus ditinjau admin. Jangan menjual kembali stoknya.
function dueR04_(o, now) {
  if (o.transactionState !== 'COMMITTED' || o.paymentStatus !== 'UNPAID' ||
      !['NEW','CONFIRMED'].includes(o.fulfillment) || o.preparedAt) return false;
  const end = deadlineR04_(o);
  return !!end && Date.parse(end) <= now;
}

function syncLedgerR04_(orders) {
  const states = new Map();
  orders.forEach(o=>{
    if (o.transactionState === 'COMMITTED') states.set(o.id,labelStokR05_(o.fulfillment));
  });
  if (!states.size) return 0;
  const sheet=databaseSheet_('StockLedger'), col=HV_SCHEMA.StockLedger.indexOf('state')+1;
  let changed=0;
  rows_('StockLedger').forEach(r=>{
    const next=states.get(r.orderId);
    if (!next || r.state===next) return;
    // Perbarui setiap baris produk milik pesanan ini.
    sheet.getRange(r._row,col).setValue(next);
    changed++;
  });
  if (changed) forgetRows_('StockLedger');
  return changed;
}

function sweepR04_(quick) {
  if (!databaseLayout_().r04) return;
  const now=Date.now(), orders=rows_('Orders');
  const candidates=orders.filter(o=>dueR04_(o,now));
  let expired=0, review=0;
  if (candidates.length) {
    const paid=new Set(rows_('Payments').map(p=>p.orderId));
    const proof=new Set(rows_('Files').filter(f=>f.kind==='STRUK').map(f=>f.orderId));
    candidates.forEach(o=>{
      if (paid.has(o.id) || proof.has(o.id)) {review++;return;}
      patch_('Orders',o,{fulfillment:'EXPIRED',paymentDeadline:deadlineR04_(o)});
      o.fulfillment='EXPIRED';
      expired++;
      audit_({id:'SYSTEM'},'EXPIRED',o.id,'Batas pembayaran terlewati sebelum proses persiapan.');
    });
  }
  return {expired, review, ledger:quick && !expired ? 0 : syncLedgerR04_(orders)};
}

// Pemicu privat. Rekonsiliasi ulang juga memperbaiki penulisan ledger yang sempat terputus.
function expiryR04_() {
  return withLock_(sweepR04_);
}
function triggerR04_() {
  if (!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='expiryR04_'))
    ScriptApp.newTrigger('expiryR04_').timeBased().everyMinutes(5).create();
}

function guardR04_(orders, refunds) {
  if (refunds.length || orders.some(o=>o.fulfillment==='CANCELLED' ||
    R04_REMOVED.some(k=>o[k] && !(k==='refundStatus' && o[k]==='NONE') &&
      !(k==='refundAmount' && Number(o[k])===0))))
    throw new Error('Riwayat pembatalan atau refund ditemukan. Migrasi dihentikan. Jangan hapus data.');
  if (orders.some(o=>o.transactionState!=='COMMITTED'))
    throw new Error('Ada transaksi belum tuntas. Periksa transaksi sebelum migrasi.');
}

function upgradeHealthyVibesR05() {
  requireSetupAccess_();
  return withLock_(()=>{
    const old=databaseLayout_();
    if (!old.fresh) throw new Error('Khusus database Fresh E2.');
    validateFresh_();
    if (old.r04 && !old.r05) throw new Error('Paket khusus R03. Database R04 sudah aktif.');
    if (old.r05) {
      triggerR04_();
      const result={status:'R05 sudah aktif',database:database_().getUrl(),checks:sweepR04_()};
      console.info(JSON.stringify(result));return result;
    }
    if (settings_().ordersEnabled!=='false') throw new Error('Tutup pemesanan dahulu melalui Pengaturan.');
    const orders=rows_('Orders');
    guardR04_(orders,rows_('Refunds'));
    const props=PropertiesService.getScriptProperties();
    const source=database_();
    const backup=backup_({id:'SYSTEM'});
    SpreadsheetApp.flush();
    console.info('Backup sebelum R05 '+backup.folderUrl);
    const file=DriveApp.getFileById(old.mainId).makeCopy('dbHealthyVibes R05 '+now_().slice(0,10),DriveApp.getFolderById(old.rootId));
    const db=SpreadsheetApp.openById(file.getId());
    Object.keys(HV_SCHEMA).filter(n=>!HV_LOG_TABLES.includes(n)).forEach(n=>
      verifyDatabaseCopy_(source.getSheetByName(n),db.getSheetByName(n),HV_SCHEMA[n].length));
    const first=HV_SCHEMA.Orders.indexOf(R04_REMOVED[0]);
    if (first<0 || R04_REMOVED.some((k,i)=>HV_SCHEMA.Orders[first+i]!==k))
      throw new Error('Urutan kolom tidak sesuai.');
    db.getSheetByName('Orders').deleteColumns(first+1,R04_REMOVED.length);
    db.deleteSheet(db.getSheetByName('Refunds'));
    SpreadsheetApp.flush();
    const logFile=DriveApp.getFileById(old.logId).makeCopy('dbTranslog R05 '+now_().slice(0,10),DriveApp.getFolderById(old.rootId));
    const logs=SpreadsheetApp.openById(logFile.getId());
    HV_LOG_TABLES.forEach(n=>verifyDatabaseCopy_(database_(n).getSheetByName(n),logs.getSheetByName(n),HV_SCHEMA[n].length));
    const layout=Object.assign({},old,{mainId:db.getId(),logId:logs.getId(),r04:true,r05:true});
    hvDbOperation_.layout=layout;
    hvDbOperation_.rows=Object.create(null);
    hvDbOperation_.books[layout.mainId]=db;
    hvDbOperation_.issued={};
    schemaR04_();
    const counters=exportDatabaseCounters_(old.mainId);
    delete counters.ids.Refunds;
    Object.keys(HV_SCHEMA).filter(n=>HV_SCHEMA[n].includes('id')).forEach(n=>{
      const last=Number(counters.ids[n]);
      if (!Number.isInteger(last) || last<100000 || last>999999 ||
          rows_(n).some(row=>Number(n==='Orders'?row._pk:row.id)>last))
        throw new Error('Urutan ID tidak sesuai untuk '+n+'. Database asal tetap aktif.');
    });
    const keys=databaseCounterProperties_(layout.mainId,counters);
    Object.keys(keys).forEach(k=>props.setProperty(k,keys[k]));
    validateFresh_();
    const checks=sweepR04_();
    SpreadsheetApp.flush();
    hvDbOperation_.rows=Object.create(null);
    validateFresh_();
    triggerR04_();
    // Deployment lama tetap membaca skema lama yang sudah ditutup.
    props.setProperty('HV_R04_LAYOUT',JSON.stringify(layout));
    const result={status:'R05 AKTIF',database:db.getUrl(),log:logs.getUrl(),backup:backup.folderUrl,checks};
    console.info(JSON.stringify(result));return result;
  });
}

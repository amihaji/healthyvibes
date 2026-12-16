const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const assert = require('node:assert/strict');

function fixture(rowsByName = {}) {
  const props = new Map([['DATABASE_ID', 'staging'], ['ROOT_FOLDER_ID', 'root'],
    ['HV_E2_STAGING_SCRIPT_ID', 'script'], ['HV_E2_STAGING_SOURCE_ID', 'staging']]);
  const books = new Map();
  const folders = new Map();
  const files = new Map();
  const stats = { open: 0, bodyRead: 0, lock: 0, copies: 0 };
  let serial = 0;
  let held = false;
  const id = () => String(++serial);
  const iterator = entries => ({ hasNext: () => entries.length > 0, next: () => entries.shift() });
  const context = vm.createContext({
    console: { info() {} },
    Session: { getActiveUser: () => ({ getEmail: () => 'owner' }), getEffectiveUser: () => ({ getEmail: () => 'owner' }) },
    ScriptApp: { getScriptId: () => 'script' },
    Utilities: { getUuid: () => 'legacy-uuid', formatDate: () => '10/12/2026' },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: key => props.get(key) ?? null,
      setProperties: values => Object.entries(values).forEach(([k,v])=>props.set(k,v)), getProperties: () => Object.fromEntries(props), deleteProperty: key => props.delete(key),
      setProperty: (key, value) => { props.set(key, value); }
    }) },
    LockService: { getScriptLock: () => ({
      hasLock: () => held, tryLock: () => { if (held) return false; held = true; stats.lock++; return true; },
      releaseLock: () => { held = false; }
    }) },
    SpreadsheetApp: {
      create: name => book(id(), name, { Sheet1: [] }),
      openById: key => { stats.open++; assert.ok(books.has(key), key); return books.get(key); },
      flush() {}
    },
    DriveApp: { createFolder: label => folder(id(),label),
      getFileById: key => { assert.ok(files.has(key), key); return files.get(key); },
      getFolderById: key => { assert.ok(folders.has(key), key); return folders.get(key); }
    }
  });
  function folder(key, name) {
    const contents = new Map();
    const result = {
      contents, getId: () => key, getName: () => name, isTrashed: () => false,
      createFolder: label => folder(id(), label),
      createFile: (label, content) => {
        const file = { getBlob: () => ({ getDataAsString: () => content }) };
        contents.set(label, file);
        return file;
      },
      getFilesByName: label => iterator(contents.has(label) ? [contents.get(label)] : []),
      getFiles: () => iterator([])
    };
    folders.set(key, result);
    return result;
  }
  function sheet(book, name, values) {
    const rows = structuredClone(values);
    const result = {
      rows, getName: () => name, getLastRow: () => rows.length,
      getLastColumn: () => rows[0]?.length ?? 0, getMaxColumns: () => 100, getMaxRows: () => 1000, setFrozenRows() {}, deleteRows(first,count){rows.splice(first-1,count);},
      deleteColumns(first,count){rows.forEach(r=>r.splice(first-1,count));},
      copyTo(target) { return sheet(target, 'Copy of ' + name, rows); },
      setName(label) { book.sheets.delete(name); name = label; book.sheets.set(name, result); return result; },
      getRange(row, column, count, width) {
        const grid = transform => Array.from({ length: count }, (_, r) =>
          Array.from({ length: width }, (_, c) => transform(rows[row - 1 + r]?.[column - 1 + c] ?? '')));
        return {
          getValues: () => { if (row >= 2) stats.bodyRead++; return grid(value => value); },
          getDisplayValues: () => grid(String),
          getFormulas: () => grid(value => typeof value === 'string' && value.startsWith('=') ? value : ''),
          getNumberFormats: () => grid(() => 'General'), setNumberFormats() {}, setNumberFormat() {},
          setValue(value) { this.setValues([[value]]); },
          setValues(values) {
            values.forEach((line, r) => line.forEach((value, c) => {
              rows[row - 1 + r] ??= [];
              rows[row - 1 + r][column - 1 + c] = value;
            }));
          }
        };
      }
    };
    book.sheets.set(name, result);
    return result;
  }
  function book(key, name, contents, parent) {
    const result = {
      insertSheet: label => sheet(result,label,[]), sheets: new Map(), getId: () => key, getUrl: () => 'mock:' + key,
      getSheetByName: label => result.sheets.get(label), getSheets: () => [...result.sheets.values()],
      getSpreadsheetTimeZone: () => 'Asia/Makassar', getSpreadsheetLocale: () => 'id_ID',
      setSpreadsheetTimeZone() {}, setSpreadsheetLocale() {},
      deleteSheet: tab => result.sheets.delete(tab.getName())
    };
    const file = {
      getId: () => key, isTrashed: () => false,
      getParents: () => iterator(parent ? [parent] : []),
      moveTo: destination => { parent = destination; },
      makeCopy: (label, destination) => {
        stats.copies++;
        const data = Object.fromEntries([...result.sheets].map(([n, tab]) => [n, tab.rows]));
        return files.get(book(id(), label, data, destination).getId());
      }
    };
    Object.entries(contents).forEach(([label, values]) => sheet(result, label, values));
    files.set(key, file);
    books.set(key, result);
    return result;
  }
  for (const file of ['Store.gs', 'Schema.gs', 'DatabaseMigration.gs', 'Files.gs', 'Recovery.gs', 'Accounts.gs']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', file), 'utf8'), context, { filename: file });
  }
  const schema = JSON.parse(vm.runInContext('JSON.stringify(HV_SCHEMA)', context));
  const root = folder('root', 'STAGING');
  const contents = Object.fromEntries(Object.entries(schema).map(([name, fields]) => [
    name, [fields, ...(rowsByName[name] || []).map(row => fields.map(field => row[field] ?? ''))]
  ]));
  const staging = book('staging', 'E.1.6 staging', contents, root);
  const destinations = Object.fromEntries(['BACKUP', 'PRODUK', 'INVOICE', 'STRUK', 'TANDATERIMA']
    .map(kind => [kind, folder('folder-' + kind, kind)]));
  context.folder_ = kind => destinations[kind];
  context.SpreadsheetApp.flush = () => {};
  return { context, staging, books, props, stats, folders, files, destinations };
}

test('Migrasi membagi 21+2 tabel dan mempertahankan ID, kode, data serta laporan relasi', () => {
  const f = fixture({
    Categories: [{ id: 'legacy-category' }],
    Products: [{ id: 'legacy-product', categoryId: 'legacy-category', idProduk: 'DR001' }],
    AuditLog: [{ id: 'log-legacy' }],
    BackupLog: [{ id: 'backup-legacy' }],
    Testimonials: [{ id: 'testimoni', orderId: 'legacy-absent' }]
  });
  f.props.set('MASTER_CODE_staging_DR', '20');
  f.props.set('SECURITY_KEY', 'not-exported');
  const result = f.context.migrateHealthyVibesE2Staging();
  assert.equal(f.props.get('MASTER_CODE_' + result.mainId + '_DR'), '20');
  assert.equal(result.mainTables, 21);
  assert.equal(result.logTables, 2);
  assert.equal(f.books.get(result.mainId).getSheets().length, 21);
  assert.equal(f.books.get(result.logId).getSheets().length, 2);
  assert.equal(result.report.Testimonials.missingReferenceKeys.orderId, 1);
  assert.equal(f.staging.getSheets().length, 23);
  const product = f.context.rows_('Products')[0];
  assert.equal(product.id, 'legacy-product');
  assert.equal(product.code, 'DR001');
  assert.equal(f.context.rows_('AuditLog')[0].id, 'log-legacy');
  assert.equal(f.context.migrateHealthyVibesE2Staging().status, 'ALREADY_ACTIVE');
  assert.equal(f.stats.copies, 1);
});

test('Migrasi menolak sumber yang tidak terikat, pengguna anonim, header salah, ID ganda, dan formula', () => {
  for (const [modify, message] of [
    [f => f.props.delete('HV_E2_STAGING_SCRIPT_ID'), /staging belum cocok/],
    [f => { f.context.Session.getActiveUser = () => ({ getEmail: () => '' }); }, /akun pemilik/],
    [f => { f.staging.getSheetByName('Orders').rows[0][0] = 'wrong'; }, /Skema tabel Orders/],
    [f => { f.staging.getSheetByName('Products').rows.push([...f.staging.getSheetByName('Products').rows[1]]); }, /kunci kosong atau ganda/i],
    [f => { f.staging.getSheetByName('Products').rows[1][2] = '=NOW()'; }, /formula/]
  ]) {
    const f = fixture({ Products: [{ id: 'legacy' }] });
    modify(f);
    assert.throws(() => f.context.migrateHealthyVibesE2Staging(), message);
    assert.equal(f.props.has('HV_DATABASE_LAYOUT'), false);
    assert.equal(f.stats.copies, 0);
  }
});

test('Perbedaan data pada salinan membatalkan aktivasi; retry membuat target baru', () => {
  const f = fixture({ Products: [{ id: 'legacy', idProduk: 'SN013' }] });
  const original = f.files.get('staging').makeCopy;
  f.files.get('staging').makeCopy = (...args) => {
    const copy = original(...args);
    f.books.get(copy.getId()).getSheetByName('Products').rows[1][11] = 'DR003';
    return copy;
  };
  assert.throws(() => f.context.migrateHealthyVibesE2Staging(), /Isi salinan berbeda/);
  assert.equal(f.props.has('HV_DATABASE_LAYOUT'), false);
  assert.equal(f.staging.getSheetByName('Products').rows[1][11], 'SN013');
  f.files.get('staging').makeCopy = original;
  assert.equal(f.context.migrateHealthyVibesE2Staging().status, 'ACTIVATED');
});

test('ID tabel berurutan, bertipe string, aman antaroperasi dan berhenti saat habis', () => {
  const f = fixture({ Products: [{ id: 100004, idProduk: 'DR001' }] });
  assert.equal(f.context.withLock_(() => f.context.recordId_('Products')), 'legacy-uuid');
  const result = f.context.migrateHealthyVibesE2Staging();
  f.context.withLock_(() => {
    assert.equal(f.context.recordId_('Products'), '100005');
    assert.equal(f.context.recordId_('Products'), '100006');
    assert.equal(f.context.recordId_('Categories'), '100001');
    assert.throws(() => f.context.withLock_(() => assert.fail()), /sedang memproses/);
  });
  f.context.withLock_(() => {
    assert.equal(f.context.recordId_('Products'), '100007');
    assert.equal(f.context.rows_('Products')[0].id, '100004');
  });
  f.props.set('HV_SEQ_' + result.mainId + '_Products', '999999');
  assert.throws(() => f.context.withLock_(() => f.context.recordId_('Products')), /sudah habis/);
});

test('Cache membaca isi Sheet sekali per operasi dan menampilkan hasil write/retry terbaru', () => {
  const f = fixture({ Products: [{ id: 'legacy', idProduk: 'DR001', price: 10 }] });
  f.context.migrateHealthyVibesE2Staging();
  const { context, stats } = f;
  const before = { ...stats };
  context.withLock_(() => {
    const product = context.rows_('Products')[0];
    product.price = 100;
    for (let i = 0; i < 10; i++) assert.equal(context.rows_('Products')[0].price, 10);
    assert.equal(stats.bodyRead - before.bodyRead, 1);
    assert.equal(stats.open - before.open, 1);
    context.patch_('Products', product, { price: 20 });
    assert.equal(context.rows_('Products')[0].price, 20);
    context.append_('AuditLog', { id: 'new-log' });
    assert.equal(context.rows_('AuditLog')[0].id, 'new-log');
  });
  const lastReads = stats.bodyRead;
  context.withLock_(() => assert.equal(context.rows_('Products')[0].price, 20));
  assert.equal(stats.bodyRead, lastReads + 1);
});

test('Backup versi 2 menyalin kedua spreadsheet dan restore membuat layout staging baru', () => {
  const f = fixture({
    Settings: [{ key: 'ordersEnabled', value: 'true' }],
    Sessions: [{ id: 'session', revoked: false }],
    PasswordResets: [{ id: 'reset' }]
  });
  const { context, props, folders, books, files } = f;
  context.migrateHealthyVibesE2Staging();
  const layoutBefore = props.get('HV_DATABASE_LAYOUT');
  const activeId = JSON.parse(layoutBefore).mainId;
  props.set('MASTER_CODE_' + activeId + '_DR', '44');
  props.set('SECURITY_KEY', 'not-exported');
  context.withLock_(() => context.backup_({ id: 'admin' }));
  const backup = context.rows_('BackupLog')[0];
  assert.equal(backup.status, 'COMPLETED');
  const manifest = JSON.parse(folders.get(backup.folderId).contents.get('manifest.json').getBlob().getDataAsString());
  assert.equal(manifest.version, 2);
  assert.equal(manifest.counters.codes.DR, '44');
  assert.ok(!JSON.stringify(manifest).includes('not-exported'));
  assert.notEqual(manifest.logDatabaseId, manifest.databaseId);
  assert.equal(context.listBackups_({}).items[0].fileCount, 2);
  files.get(manifest.logDatabaseId).isTrashed = () => true;
  assert.equal(context.listBackups_({}).items[0].available, false);
  files.get(manifest.logDatabaseId).isTrashed = () => false;
  context.withLock_(() => context.restoreStaging_({ id: 'admin' }, {
    folderId: backup.folderId, confirmation: 'RESTORE KE STAGING'
  }));
  const restored = [...folders.values()].find(item => item.getName().startsWith('RESTORE-STAGING'));
  const config = JSON.parse(restored.contents.get('konfigurasi-staging.json').getBlob().getDataAsString());
  const layout = JSON.parse(config.HV_DATABASE_LAYOUT);
  assert.notEqual(layout.mainId, JSON.parse(layoutBefore).mainId);
  assert.notEqual(layout.logId, JSON.parse(layoutBefore).logId);
  assert.equal(config.counterProperties['MASTER_CODE_' + layout.mainId + '_DR'], '44');
  const restoredDb = books.get(layout.mainId);
  assert.equal(restoredDb.getSheetByName('Settings').rows[1][1], 'false');
  assert.equal(restoredDb.getSheetByName('Sessions').rows[1][7], true);
  assert.ok(restoredDb.getSheetByName('PasswordResets').rows[1][6]);
  assert.equal(props.get('HV_DATABASE_LAYOUT'), layoutBefore);
});

test('Backup lama tetap memakai manifest versi 1 dan menghasilkan salinan satu spreadsheet', () => {
  const { context, folders, props } = fixture({
    Settings: [{ key: 'ordersEnabled', value: 'true' }]
  });
  context.withLock_(() => context.backup_({ id: 'admin' }));
  const backup = context.rows_('BackupLog')[0];
  const manifest = JSON.parse(folders.get(backup.folderId).contents.get('manifest.json').getBlob().getDataAsString());
  assert.equal(manifest.version, 1);
  context.withLock_(() => context.restoreStaging_({ id: 'admin' }, {
    folderId: backup.folderId, confirmation: 'RESTORE KE STAGING'
  }));
  const restored = [...folders.values()].find(item => item.getName().startsWith('RESTORE-STAGING'));
  const config = JSON.parse(restored.contents.get('konfigurasi-staging.json').getBlob().getDataAsString());
  assert.equal(config.HV_DATABASE_LAYOUT, undefined);
  assert.equal(props.get('DATABASE_ID'), 'staging');
});

test('Backup yang gagal menyalin dbTranslog tidak dipublikasikan sebagai selesai', () => {
  const f = fixture();
  const layout = f.context.migrateHealthyVibesE2Staging();
  f.files.get(layout.logId).makeCopy = () => { throw new Error('Drive tidak tersedia'); };
  assert.throws(() => f.context.withLock_(() => f.context.backup_({ id: 'admin' })), /Drive tidak tersedia/);
  const records = f.context.rows_('BackupLog');
  assert.equal(records.length, 1);
  assert.equal(records[0].status, 'STARTED');
  assert.equal(f.context.listBackups_({}).total, 0);
});

function freshFixture() {
  const f=fixture(), c=f.context;
  for (const file of ['Fresh','Orders','Auth','Api','Admin','DatabaseAudit','Rules']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../apps-script/'+file+'.gs'),'utf8'),c,{filename:file});
  }
  const cache=new Map();
  c.CacheService={getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v)})};
  c.Utilities.getUuid=()=>require('node:crypto').randomUUID();
  c.Utilities.newBlob=value=>({getBytes:()=>Buffer.from(value)});
  c.bcrypt_=()=>({hashSync:v=>'mock:'+v,compareSync:(v,h)=>h==='mock:'+v});
  f.props.set('SECURITY_KEY','a'.repeat(64));
  f.props.set('FONNTE_TOKEN','mock');
  f.props.set('INITIAL_ADMIN_USERNAME','mockadmin');
  f.props.set('INITIAL_ADMIN_PASSWORD',c.Utilities.getUuid());
  return f;
}

test('Fresh 21+2, default, admin, ID teks, isolasi sumber dan rollback',()=>{
  const f=freshFixture(),c=f.context;
  const before=JSON.stringify(f.staging.getSheetByName('Users').rows);
  c.installFreshE2();
  const layout=JSON.parse(f.props.get('HV_DATABASE_LAYOUT'));
  assert.equal(f.books.get(layout.mainId).sheets.size,21);
  assert.equal(f.books.get(layout.logId).sheets.size,2);
  assert.equal(f.props.has('INITIAL_ADMIN_PASSWORD'),false);
  c.withLock_(()=>{
    assert.equal(c.rows_('Users')[0].id,'100001');
    assert.equal(c.rows_('Users')[0].mustChangePassword,true);
    assert.equal(c.settings_().ordersEnabled,'false');
    assert.equal(c.rows_('Settings')[0].id,'100001');
    assert.equal(c.rows_('AuditLog')[0].id,'100001');
  });
  c.installFreshE2();
  assert.equal(f.books.size,3);
  assert.throws(()=>c.rollbackFreshE2(),/CONFIRM/);
  f.props.set('CONFIRM_ROLLBACK','ROLLBACK E2');
  c.rollbackFreshE2();
  assert.equal(f.props.has('HV_DATABASE_LAYOUT'),false);
  assert.equal(f.props.get('DATABASE_ID'),'staging');
  assert.equal(JSON.stringify(f.staging.getSheetByName('Users').rows),before);
});
test('Kegagalan validasi tidak mengganti database lama',()=>{
  const f=freshFixture();
  f.context.validateFresh_=()=>{throw Error('simulasi gagal')};
  assert.throws(()=>f.context.installFreshE2(),/simulasi gagal/);
  assert.equal(f.props.has('HV_DATABASE_LAYOUT'),false);
  assert.equal(f.props.get('DATABASE_ID'),'staging');
});
test('Cache lintas operasi, invalidasi tulis, cegah ID duplikat dan perubahan ID',()=>{
  const f=freshFixture(),c=f.context;
  c.installFreshE2();
  c.withLock_(()=>{
    const row=c.append_('Categories',{name:'A'});
    assert.throws(()=>c.append_('Categories',row),/dialokasikan/);
    assert.throws(()=>c.patch_('Categories',row,{id:'100002'}),/ID/);
    c.rows_('Categories');
  });
  const reads=f.stats.bodyRead;
  c.withLock_(()=>{
    const row=c.rows_('Categories')[0];
    assert.equal(f.stats.bodyRead,reads);
    c.patch_('Categories',row,{name:'B'});
  });
  c.withLock_(()=>assert.equal(c.rows_('Categories')[0].name,'B'));
});
test('Checkout terputus, retry batch, kode HV dan FK fisik, pengiriman, audit relasi',()=>{
  const f=freshFixture(),c=f.context;
  c.installFreshE2();
  c.withLock_(()=>{
    const cat=c.append_('Categories',{name:'A'});
    const items=['DR001','SN013'].map(code=>{
      const product=c.append_('Products',{code,categoryId:cat.id});
      const pool=c.append_('ReadyStock',{productId:product.id,capacity:5});
      return {productId:product.id,poolId:pool.id,quantity:1,unitPrice:5000};
    });
    const order=c.append_('Orders',{id:'HV-141226-0001',customerId:'100001',total:12000,type:'DIRECT',transactionState:'PREPARING',
      snapshotJson:JSON.stringify({items,shipping:{provider:'mock',fee:2000}})});
    const batch=c.batchAppend_;
    c.batchAppend_=(name,list)=>{if(name==='StockLedger')throw Error('putus');return batch(name,list)};
    assert.throws(()=>c.finishOrder_(order),/putus/);
    c.batchAppend_=batch;
    c.recoverOrders_();c.recoverOrders_();
    assert.equal(c.rows_('OrderItems').length,2);
    assert.equal(c.rows_('StockLedger').length,2);
    assert.equal(c.rows_('Shipping')[0].id,'100001');
    assert.equal(c.rows_('Shipping')[0].orderId,order.id);
    assert.equal(c.databaseSheet_('OrderItems').rows[1][1],'100001');
    assert.equal(c.rows_('Orders')[0].transactionState,'COMMITTED');
    assert.equal(c.rows_('Products')[1].code,'SN013');
    const admin=c.rows_('Users')[0];
    for(let i=0;i<2;i++) c.verifyPayment_(admin,{orderId:order.id,amount:12000,reference:'mock-1'});
    assert.equal(c.rows_('Payments').length,1);
    assert.equal(c.rows_('Orders')[0].paymentStatus,'PAID');
    assert.ok(c.adminData_(admin,{page:'Dashboard'}).kpi);
    c.validateFresh_();
    c.databaseSheet_('Products').rows[1][1]='999999';
    assert.throws(()=>c.validateFresh_(),/Relasi/);
  });
});
test('Backup dan restore fresh tidak mengubah layout aktif',()=>{
  const f=freshFixture(),c=f.context;
  c.installFreshE2();
  const layout=f.props.get('HV_DATABASE_LAYOUT');
  c.withLock_(()=>{
    c.backup_({id:'100001'});
    const row=c.rows_('BackupLog')[0];
    assert.ok(row.logFileId);
    c.restoreStaging_({id:'100001'},{folderId:row.folderId,confirmation:'RESTORE KE STAGING'});
  });
  assert.equal(f.props.get('HV_DATABASE_LAYOUT'),layout);
});
test('Arsip hanya memangkas audit lama setelah verifikasi dan tidak mengulang ID',()=>{
  const f=freshFixture(),c=f.context;
  c.installFreshE2();
  c.withLock_(()=>{c.databaseSheet_('AuditLog').rows[1][1]='2020-01-01'});
  assert.equal(c.archiveAuditE2(),1);
  c.withLock_(()=>assert.equal(c.rows_('AuditLog')[0].id,'100002'));
});
test('ID pool yang sama pada stok langsung dan preorder tetap terpisah',()=>{
  const c=freshFixture().context;
  const orders=['DIRECT','PREORDER'].map((type,i)=>({type,transactionState:'COMMITTED',snapshotJson:JSON.stringify({items:[{poolId:'100001',quantity:i+1}]})}));
  assert.equal(c.usedCapacity_('100001',orders,'DIRECT'),1);
  assert.equal(c.usedCapacity_('100001',orders,'PREORDER'),2);
});
test('Counter hilang menghentikan alokasi dan tidak dimulai ulang',()=>{
  const f=freshFixture(), c=f.context;
  c.installFreshE2();
  f.props.delete('HV_SEQ_'+JSON.parse(f.props.get('HV_DATABASE_LAYOUT')).mainId+'_Products');
  assert.throws(()=>c.withLock_(()=>c.recordId_('Products')),/Counter hilang/);
});
test('Pindah kategori mempertahankan kode DR001, ID, dan sesi tetap memakai hash',()=>{
  const f=freshFixture(),c=f.context;
  const password=f.props.get('INITIAL_ADMIN_PASSWORD');
  c.installFreshE2();
  c.token_=()=>c.Utilities.getUuid();
  c.digest_=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  c.withLock_(()=>{
    const login=c.login_({username:'mockadmin',password});
    const session=c.rows_('Sessions')[0];
    assert.equal(session.tokenHash,c.digest_(login.token));
    assert.notEqual(login.token,session.id);
    const admin=c.rows_('Users')[0];
    const save=(table,record)=>c.saveMaster_(admin,{table,record});
    const a=save('Categories',{name:'Minuman',productPrefix:'DR'});
    const b=save('Categories',{name:'Snack',productPrefix:'SN'});
    const product=save('Products',{name:'A',price:100,categoryId:a.id});
    assert.equal(product.code,'DR001');
    const changed=save('Products',{...product,categoryId:b.id});
    assert.equal(changed.id,product.id);
    assert.equal(changed.code,'DR001');
    c.validateFresh_();
  });
});
test('Keranjang ke checkout E2, harga server, retry lintas request dan stok habis',()=>{
  const f=freshFixture(),c=f.context;
  c.installFreshE2();
  c.clock_=()=>({date:'2026-12-14',tomorrow:'2026-12-15',minutes:480});
  c.digest_=s=>require('node:crypto').createHash('sha256').update(s).digest('hex');
  let data;
  c.withLock_(()=>{
    c.setSetting_('ordersEnabled','true');
    c.setSetting_('preparationMinutes','15');
    c.setSetting_('intervalMinutes','30');
    c.setSetting_('discountRounding','NEAREST');
    c.append_('ServiceHours',{weekday:1,opens:'08:00',closes:'12:00',active:true});
    c.append_('Users',{username:'dummyuser',role:'Konsumen',active:true});
    const cat=c.append_('Categories',{name:'Minum',active:true});
    const product=c.append_('Products',{code:'DR001',categoryId:cat.id,name:'Mock',price:10000,active:true});
    c.append_('ReadyStock',{productId:product.id,capacity:2});
    data={type:'DIRECT',receipt:'PICKUP',date:'2026-12-14',time:'09:00',name:'Mock',phone:'0000000000',
      paymentMethod:'PICKUP_CASH',items:[{productId:product.id,quantity:2,unitPrice:1}],requestId:'mock',acceptPolicy:true};
  });
  const checkout=()=>c.withLock_(()=>c.createOrder_(data,c.rows_('Users')[1]));
  const one=checkout();
  assert.equal(one.total,20000);
  assert.equal(one.id,'HV-141226-0001');
  assert.equal(checkout().id,one.id);
  data.requestId='mock2';
  assert.throws(checkout,/mencukupi/);
  c.checkFreshE2();
});

function r04Fixture(){
  // Simulasi tanggal Sheets memakai format WITA yang sama dengan produksi.
  const f=freshFixture(),c=f.context;
  c.Date=Date; c.Utilities.formatDate=(d,z,fmt)=>fmt==="yyyy-MM-dd"?new Date(d.getTime()+28800000).toISOString().slice(0,10):"10/12/2026";
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../apps-script/UpgradeR04.gs'),'utf8'),c);
  c.installFreshE2();
  const triggers=[];
  c.ScriptApp.getProjectTriggers=()=>triggers;
  c.ScriptApp.newTrigger=name=>({timeBased(){return this;},everyMinutes(m){assert.equal(m,5);return this;},
    create(){triggers.push({getHandlerFunction:()=>name});}});
  return {...f,triggers};
}
test('R04 salinan 20+2, sumber aman, trigger tunggal, backup dan restore staging',()=>{
  const f=r04Fixture(), c=f.context;
  const old=JSON.parse(f.props.get('HV_DATABASE_LAYOUT'));
  c.upgradeHealthyVibesR05();
  const layout=JSON.parse(f.props.get('HV_R04_LAYOUT'));
  assert.notEqual(layout.mainId,old.mainId);
  assert.notEqual(layout.logId,old.logId);
  assert.deepEqual(JSON.parse(f.props.get('HV_DATABASE_LAYOUT')),old);
  assert.equal(f.books.get(old.mainId).getSheets().length,21);
  assert.equal(f.books.get(layout.mainId).getSheets().length,20);
  assert.ok(!f.books.get(layout.mainId).getSheetByName('Orders').rows[0].some(k=>/cancel|refund/i.test(k)));
  c.upgradeHealthyVibesR05();
  assert.equal(f.triggers.length,1);
  c.withLock_(()=>{
    const restore=row=>c.restoreStaging_({id:'100001'},{folderId:row.folderId,confirmation:'RESTORE KE STAGING'});
    assert.throws(()=>restore(c.rows_('BackupLog')[0]),/versi aplikasi/);
    c.backup_({id:'100001'});
    restore(c.rows_('BackupLog')[1]);
  });
  c.checkFreshE2();
});
test('R04 gagal sebelum aktivasi mempertahankan database aktif',()=>{
  const f=r04Fixture(),c=f.context, old=f.props.get('HV_DATABASE_LAYOUT');
  c.ScriptApp.newTrigger=()=>{throw Error('izin trigger')};
  assert.throws(()=>c.upgradeHealthyVibesR05(),/izin trigger/);
  assert.equal(f.props.get('HV_DATABASE_LAYOUT'),old);
  assert.equal(f.props.has('HV_R04_LAYOUT'),false);
});
test('R04 lindungi riwayat dan transaksi terputus',()=>{
  const c=r04Fixture().context;
  assert.throws(()=>c.guardR04_([],[{}]),/Riwayat/);
  assert.throws(()=>c.guardR04_([{cancelReason:'lama'}],[]),/Riwayat/);
  assert.throws(()=>c.guardR04_([{transactionState:'PREPARING'}],[]),/tuntas/);
});
test('R04 batas WITA, pembayaran tunai, persiapan dan lunas',()=>{
  const c=r04Fixture().context;
  const order={transactionState:'COMMITTED',fulfillment:'CONFIRMED',type:'DIRECT',paymentMethod:'QRIS',
    paymentStatus:'UNPAID',date:'2026-12-25',time:'16:00'};
  const at=Date.parse('2026-12-25T08:00:00Z');
  assert.equal(c.dueR04_(order,at-1),false);
  assert.equal(c.dueR04_(order,at),true);
  for(const patch of [{paymentMethod:'PICKUP_CASH'},{paymentStatus:'PAID'},{preparedAt:'yes'},{fulfillment:'READY'}])
    assert.equal(c.dueR04_({...order,...patch},at),false);
  assert.equal(c.dueR04_({...order,type:'PREORDER',paymentDeadline:'2026-12-25T18:00:00+08:00'},at),false);
});
test('R04 saldo stok, bukti tunggu verifikasi, transaksi lama dan idempotensi',()=>{
  const f=r04Fixture(),c=f.context;
  c.withLock_(()=>{
    const cat=c.append_('Categories',{name:'Kue',active:true});
    const product=c.append_('Products',{code:'SN001',categoryId:cat.id,name:'Kue',price:10000,active:true});
    const pool=c.append_('ReadyStock',{productId:product.id,capacity:10});
    for(let i=1;i<=4;i++){
      const id='HV-010125-000'+i;
      const o=c.append_('Orders',{id,transactionState:'COMMITTED',type:'DIRECT',date:'2025-01-01',time:'10:00',
        paymentStatus:i===1?'PAID':'UNPAID',paymentMethod:'TRANSFER',fulfillment:i===1?'COMPLETED':'NEW',
        snapshotJson:JSON.stringify({items:[{poolId:pool.id,quantity:1}]}),refundStatus:'NONE'});
      c.append_('StockLedger',{orderId:id,productId:product.id,poolId:pool.id,quantity:1,poolTable:'ReadyStock',state:'RESERVED',lineKey:id+':0'});
      if(i===3)c.append_('Files',{orderId:id,kind:'STRUK',driveFileId:'dummy'});
      if(i===4)c.append_('Payments',{orderId:id,amount:10000});
    }
  });
  const result=c.upgradeHealthyVibesR05();
  assert.equal(result.checks.expired,1);
  assert.equal(result.checks.review,2);
  assert.equal(c.expiryR04_().ledger,0);
  c.withLock_(()=>{
    assert.equal(c.rows_('StockLedger').map(r=>r.state).join(','),'Selesai,Batal Otomatis,Pesanan Baru,Pesanan Baru');
    assert.equal(c.usedCapacity_('100001',c.rows_('Orders'),'DIRECT'),3);
    assert.throws(()=>c.verifyPayment_({},{orderId:'HV-010125-0002'}),/tidak dapat/);
  });
});

test('R04 checkout tutup dan buka dengan keranjang terisi',()=>{
  const code=fs.readFileSync(path.join(__dirname,'../js/client.js'),'utf8');
  const c=vm.createContext({state:{catalog:{settings:{ordersEnabled:'false'}}},
    cartSummary:()=>({lines:[{product:{id:'1',name:'A',unitPrice:1},quantity:1}],total:1}),
    safe:String,buttonLabel:()=>'',iconButton:()=>'',rupiah:String});
  vm.runInContext(code.slice(code.indexOf('  function renderCart()'),code.indexOf('\n  }',code.indexOf('  function renderCart()'))+4),c);
  assert.match(c.renderCart(),/checkout-button" type="button" disabled/);
  c.state.catalog.settings.ordersEnabled='true';
  assert.doesNotMatch(c.renderCart(),/checkout-button" type="button" disabled/);
});
test('R04 preorder dilepas pada 18 WITA, stok langsung tetap terpisah',()=>{
  const c=r04Fixture().context;
  const o={type:'PREORDER',paymentMethod:'TRANSFER',paymentStatus:'UNPAID',fulfillment:'NEW',
    transactionState:'COMMITTED',paymentDeadline:'2026-12-16T18:00:00+08:00',
    snapshotJson:JSON.stringify({items:[{poolId:'100001',quantity:2}]})};
  const at=Date.parse('2026-12-16T10:00:00Z');
  assert.equal(c.dueR04_(o,at-1),false);
  assert.equal(c.dueR04_(o,at),true);
  assert.equal(c.usedCapacity_('100001',[o],'PREORDER'),2);
  o.fulfillment='EXPIRED';
  const orders=[o,{...o,type:'DIRECT',fulfillment:'COMPLETED'}];
  assert.equal(c.usedCapacity_('100001',orders,'PREORDER'),0);
  assert.equal(c.usedCapacity_('100001',orders,'DIRECT'),2);
});
test('R04 penyelesaian baru mengubah ledger sekali dan menolak pengulangan',()=>{
  const f=r04Fixture(),c=f.context;
  c.upgradeHealthyVibesR05();
  c.withLock_(()=>{
    assert.throws(()=>c.quote_({}),/belum membuka/);
    const id='HV-010125-0099',user={id:'100001'},data={orderId:id,status:'COMPLETED'};
    c.append_('Orders',{id,transactionState:'COMMITTED',type:'DIRECT',receipt:'DELIVERY',fulfillment:'DISPATCHED',paymentStatus:'PAID',total:37000});
    c.append_('Payments',{orderId:id,amount:37000});
    c.append_('StockLedger',{orderId:id,state:'RESERVED',lineKey:id+':0'});
    assert.throws(()=>c.fulfillment_(user,data),/tanda terima/);
    c.append_('Files',{orderId:id,kind:'TANDATERIMA'});
    c.fulfillment_(user,data);
    assert.equal(c.rows_('StockLedger')[0].state,'Selesai');
    assert.throws(()=>c.fulfillment_(user,data),/tidak valid/);
  });
});

test('R05 semua tahap pengiriman, dua produk dan sinkronisasi berulang',()=>{
 const c=r04Fixture().context;
 c.upgradeHealthyVibesR05();
 c.withLock_(()=>{
  const id='HV-010125-0098';
  c.append_('Orders',{id,transactionState:'COMMITTED',type:'DIRECT',receipt:'DELIVERY',fulfillment:'NEW',paymentStatus:'PAID',total:37000});
  c.append_('Payments',{orderId:id,amount:37000});
  c.append_('Files',{orderId:id,kind:'TANDATERIMA'});
  for(let i=0;i<2;i++) c.append_('StockLedger',{orderId:id,state:'RESERVED',quantity:i+1,lineKey:id+':'+i});
  c.syncLedgerR04_(c.rows_('Orders'));
  for(const [status,label] of Object.entries({NEW:'Pesanan Baru',CONFIRMED:'Dikonfirmasi',PREPARING:'Sedang Disiapkan',READY:'Siap Diterima',DISPATCHED:'Sedang Dikirim',COMPLETED:'Selesai'})){
   if(status!=='NEW') c.fulfillment_({id:'100001'},{orderId:id,status});
   assert.equal(c.rows_('StockLedger').map(r=>r.state+r.quantity).join(','),label+'1,'+label+'2');
   assert.equal(c.syncLedgerR04_(c.rows_('Orders')),0);
  }
  assert.equal(c.labelStokR05_('CANCELLED'),'Dibatalkan');
  assert.throws(()=>c.labelStokR05_('UNKNOWN'));
 });
});
test('R05.1 aset STORE tidak memutus relasi Files saat migrasi',()=>{
 const f=r04Fixture(),c=f.context;
 c.withLock_(()=>{
  for(let i=0;i<3;i++) c.append_('Files',{kind:'PRODUK',productId:'STORE',uploadedBy:'100001'});
  c.validateFresh_();
 });
 c.upgradeHealthyVibesR05();
 c.withLock_(()=>{
  c.validateFresh_();
  assert.equal(c.rows_('Files').filter(r=>r.productId==='STORE').length,3);
 });
});
for(const [field,record] of [['productId',{productId:'999999'}],['uploadedBy',{uploadedBy:'999999'}],['productId',{kind:'STRUK'}]]){
 test('R05.1 tetap menolak relasi rusak '+JSON.stringify(record),()=>{
 const f=r04Fixture(),c=f.context;
 c.withLock_(()=>{
  c.append_('Files',{kind:'PRODUK',productId:'STORE',uploadedBy:'100001',...record});
  assert.throws(()=>c.validateFresh_(),new RegExp('Files.*'+field));
 });});
}

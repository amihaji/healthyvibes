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
      getProperties: () => Object.fromEntries(props),
      setProperty: (key, value) => { props.set(key, value); }
    }) },
    LockService: { getScriptLock: () => ({
      tryLock: () => { if (held) return false; held = true; stats.lock++; return true; },
      releaseLock: () => { held = false; }
    }) },
    SpreadsheetApp: {
      create: name => book(id(), name, { Sheet1: [] }),
      openById: key => { stats.open++; assert.ok(books.has(key), key); return books.get(key); },
      flush() {}
    },
    DriveApp: {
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
      getLastColumn: () => rows[0]?.length ?? 0, getMaxColumns: () => 100,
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
      sheets: new Map(), getId: () => key, getUrl: () => 'mock:' + key,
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

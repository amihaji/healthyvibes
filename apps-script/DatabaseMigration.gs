// Jalankan dari editor project staging. API toko tidak mendaftarkan fungsi ini.
function migrateHealthyVibesE2Staging() {
  requireSetupAccess_();
  return withLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const sourceId = props.getProperty('DATABASE_ID');
    const rootId = props.getProperty('ROOT_FOLDER_ID');
    if (!sourceId || !rootId || props.getProperty('HV_E2_STAGING_SCRIPT_ID') !== ScriptApp.getScriptId() ||
        props.getProperty('HV_E2_STAGING_SOURCE_ID') !== sourceId) {
      throw new Error('Konfigurasi project dan salinan staging belum cocok.');
    }
    const current = databaseLayout_();
    if (current.logId) {
      if (current.sourceId !== sourceId) { throw new Error('Layout aktif dibuat dari salinan lain.'); }
      return { status: 'ALREADY_ACTIVE', mainId: current.mainId, logId: current.logId };
    }

    const source = database_();
    const sourceFile = DriveApp.getFileById(sourceId);
    const root = DriveApp.getFolderById(rootId);
    const parents = sourceFile.getParents();
    let inStagingRoot = false;
    while (parents.hasNext()) {
      if (parents.next().getId() === rootId) { inStagingRoot = true; }
    }
    if (!inStagingRoot) {
      throw new Error('Pindahkan Spreadsheet salinan ke folder root staging.');
    }

    const names = Object.keys(HV_SCHEMA);
    const mainNames = names.filter(function (name) { return !HV_LOG_TABLES.includes(name); });
    const sourceReport = inspectDatabaseTables_(function (name) { return source.getSheetByName(name); }, true);
    const destination = root.createFolder('MIGRASI-E2-' + now_().replace(/[:.]/g, '-'));
    const mainFile = sourceFile.makeCopy('dbHealthyVibes', destination);
    const main = SpreadsheetApp.openById(mainFile.getId());
    const logs = SpreadsheetApp.create('dbTranslog');
    DriveApp.getFileById(logs.getId()).moveTo(destination);
    logs.setSpreadsheetTimeZone(source.getSpreadsheetTimeZone());
    logs.setSpreadsheetLocale(source.getSpreadsheetLocale());
    const initialSheets = logs.getSheets();
    HV_LOG_TABLES.forEach(function (name) {
      source.getSheetByName(name).copyTo(logs).setName(name);
      main.deleteSheet(main.getSheetByName(name));
    });
    initialSheets.forEach(function (sheet) { logs.deleteSheet(sheet); });
    SpreadsheetApp.flush();

    const targetSheet = function (name) {
      return (HV_LOG_TABLES.includes(name) ? logs : main).getSheetByName(name);
    };
    const targetReport = inspectDatabaseTables_(targetSheet, true);
    if (JSON.stringify(sourceReport) !== JSON.stringify(targetReport)) {
      throw new Error('Salinan berbeda dari sumber. Layout belum diaktifkan.');
    }
    names.forEach(function (name) {
      verifyDatabaseCopy_(source.getSheetByName(name), targetSheet(name), HV_SCHEMA[name].length);
    });
    const layout = { mainId: main.getId(), logId: logs.getId(), sourceId: sourceId };
    const counters = databaseCounterProperties_(layout.mainId, exportDatabaseCounters_(sourceId));
    Object.keys(counters).forEach(function (key) { props.setProperty(key, counters[key]); });
    props.setProperty('HV_DATABASE_LAYOUT', JSON.stringify(layout));
    return { status: 'ACTIVATED', mainId: layout.mainId, logId: layout.logId,
      mainTables: mainNames.length, logTables: HV_LOG_TABLES.length, report: targetReport };
  });
}

// Relasi yang dapat diperiksa dari kolom skema. Laporan hanya berisi jumlah.
const HV_DATABASE_RELATIONS = {
  Products: { categoryId: 'Categories' },
  Discounts: { productId: 'Products' },
  ReadyStock: { productId: 'Products' },
  PreorderCapacity: { productId: 'Products' },
  PasswordResets: { userId: 'Users' },
  Sessions: { userId: 'Users' },
  Orders: { customerId: 'Users', areaId: 'ServiceAreas' },
  OrderItems: { orderId: 'Orders', productId: 'Products' },
  StockLedger: { orderId: 'Orders', productId: 'Products' },
  Payments: { orderId: 'Orders', verifiedBy: 'Users' },
  Refunds: { orderId: 'Orders', completedBy: 'Users' },
  Shipping: { orderId: 'Orders' },
  Files: { orderId: 'Orders', productId: 'Products', uploadedBy: 'Users' },
  Testimonials: { orderId: 'Orders', customerId: 'Users' }
};

function inspectDatabaseTables_(findSheet, migrating) {
  const tables = {};
  const keys = {};
  const references = {};
  Object.keys(HV_SCHEMA).forEach(function (name) {
    const sheet = findSheet(name);
    const headers = HV_SCHEMA[name];
    if (!sheet || !sheet.getLastRow() || sheet.getLastColumn() !== headers.length ||
        JSON.stringify(sheet.getRange(1, 1, 1, headers.length).getValues()[0]) !== JSON.stringify(headers)) {
      throw new Error('Skema tabel ' + name + ' berbeda dari E.1.6.');
    }
    const count = sheet.getLastRow() - 1;
    tables[name] = { rows: count };
    const ids = new Set(), unique = new Set();
    keys[name] = new Set();
    references[name] = {};
    const fields = Object.keys(HV_DATABASE_RELATIONS[name] || {});
    fields.forEach(function (field) { references[name][field] = new Set(); });
    for (let offset = 0; offset < count; offset += 500) {
      const range = sheet.getRange(offset + 2, 1, Math.min(500, count - offset), headers.length);
      if (migrating && range.getFormulas().some(function (row) { return row.some(Boolean); })) {
        throw new Error('Tabel ' + name + ' berisi formula. Pemisahan dihentikan agar referensi formula tetap aman.');
      }
      range.getValues().forEach(function (row) {
        const key = String(row[0]).trim();
        if (headers.includes('orderCode') || (HV_SCHEMA.Orders.includes('orderCode') && headers.includes('id'))) {
          const id = row[headers.indexOf('id')];
          if (ids.has(id)) throw new Error('ID ganda di '+name);
          ids.add(id);
          const business = {Orders:'orderCode',OrderItems:'lineKey',StockLedger:'lineKey',Products:'idProduk',Vouchers:'code'}[name];
          if (business) {
            const code=row[headers.indexOf(business)];
            if (!code || unique.has(code)) throw new Error('Kode kosong atau ganda di '+name);
            unique.add(code);
          }
          if (typeof id !== 'string' || !/^[1-9][0-9]{5}$/.test(id) || Number(id)<100001) throw new Error('ID teks tidak valid di '+name);
        }
        if (!key || keys[name].has(key)) { throw new Error('Kunci kosong atau ganda di tabel ' + name + '.'); }
        keys[name].add(key);
        fields.forEach(function (field) {
          const value = row[headers.indexOf(field)];
          // Aset toko disimpan oleh Files.gs dengan penanda STORE, tanpa pesanan.
          if (name==='Files' && field==='productId' && value==='STORE' &&
              row[headers.indexOf('kind')]==='PRODUK' && row[headers.indexOf('orderId')]==='') return;
          if (value !== '') { references[name][field].add(String(value)); }
        });
      });
    }
  });
  Object.keys(HV_DATABASE_RELATIONS).forEach(function (name) {
    tables[name].missingReferenceKeys = {};
    const relations = HV_DATABASE_RELATIONS[name];
    Object.keys(relations).forEach(function (field) {
      tables[name].missingReferenceKeys[field] = Array.from(references[name][field]).filter(function (value) {
        return !keys[relations[field]].has(value);
      }).length;
    });
  });
  return tables;
}

function verifyDatabaseCopy_(source, target, width) {
  const rows = source.getLastRow();
  if (target.getLastRow() !== rows) { throw new Error('Jumlah baris salinan berbeda.'); }
  for (let row = 1; row <= rows; row += 500) {
    const count = Math.min(500, rows - row + 1);
    const original = source.getRange(row, 1, count, width).getValues();
    const copy = target.getRange(row, 1, count, width).getValues();
    if (JSON.stringify(original) !== JSON.stringify(copy)) {
      throw new Error('Isi salinan berbeda pada tabel ' + source.getName() + '.');
    }
  }
}

function verifyHealthyVibesE2Database() {
  requireSetupAccess_();
  return withLock_(function () {
    databaseLayout_();
    const report = inspectDatabaseTables_(databaseSheet_, false);
    console.info(JSON.stringify(report));
    return report;
  });
}

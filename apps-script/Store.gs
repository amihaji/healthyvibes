// Setup editor tidak boleh dipicu pelanggan anonim lewat RPC HTML Service.
function requireSetupAccess_() {
  const active = Session.getActiveUser().getEmail();
  const effective = Session.getEffectiveUser().getEmail();
  if (!active || !effective || active !== effective) {
    throw new Error('Jalankan setup dari editor dengan akun pemilik project.');
  }
}

// Pengelola database. Peta cache hanya berlaku selama satu operasi terkunci.
const HV_LOG_TABLES = ['AuditLog', 'BackupLog'];
let hvDbOperation_ = null;

function databaseLayout_() {
  if (hvDbOperation_ && hvDbOperation_.layout) { return hvDbOperation_.layout; }
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('HV_DATABASE_LAYOUT');
  const layout = raw ? JSON.parse(raw) : { mainId: props.getProperty('DATABASE_ID') };
  if (raw && (!layout || !layout.mainId || !layout.logId || layout.mainId === layout.logId)) {
    throw new Error('Konfigurasi dua database tidak valid.');
  }
  if (hvDbOperation_) { hvDbOperation_.layout = layout; }
  return layout;
}

function database_(name) {
  const layout = databaseLayout_();
  const id = HV_LOG_TABLES.includes(name) && layout.logId ? layout.logId : layout.mainId;
  if (!id) {
    throw new Error('Database belum dipasang. Jalankan installHealthyVibes dari editor.');
  }
  const books = hvDbOperation_ && hvDbOperation_.books;
  if (!books) { return SpreadsheetApp.openById(id); }
  if (!books[id]) { books[id] = SpreadsheetApp.openById(id); }
  return books[id];
}

function databaseSheet_(name) {
  if (!Object.prototype.hasOwnProperty.call(HV_SCHEMA, name)) {
    throw new Error('Tabel database tidak dikenal.');
  }
  return database_(name).getSheetByName(name);
}

function forgetRows_(name) {
  if (hvDbOperation_) {
    delete hvDbOperation_.rows[name];
    hvDbOperation_.dirty = true;
  }
}

// Hanya counter ID/kode, tanpa kredensial atau pengaturan autentikasi.
function exportDatabaseCounters_(mainId) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const result = { ids: {}, codes: {} };
  [['HV_SEQ_', 'ids'], ['MASTER_CODE_', 'codes']].forEach(function (entry) {
    const prefix = entry[0] + mainId + '_';
    Object.keys(props).forEach(function (key) {
      if (key.startsWith(prefix)) { result[entry[1]][key.slice(prefix.length)] = props[key]; }
    });
  });
  return result;
}

function databaseCounterProperties_(mainId, counters) {
  const result = {};
  if (!counters) { return result; }
  Object.keys(counters.ids || {}).forEach(function (name) {
    const value = String(counters.ids[name]);
    if (!Object.prototype.hasOwnProperty.call(HV_SCHEMA, name) || !HV_SCHEMA[name].includes('id') ||
        !/^[1-9]\d{5}$/.test(value)) { throw new Error('Counter ID backup tidak valid.'); }
    result['HV_SEQ_' + mainId + '_' + name] = value;
  });
  Object.keys(counters.codes || {}).forEach(function (prefix) {
    const value = String(counters.codes[prefix]);
    if (!/^[A-Z]{2}$/.test(prefix) || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
      throw new Error('Counter kode backup tidak valid.');
    }
    result['MASTER_CODE_' + mainId + '_' + prefix] = value;
  });
  return result;
}

// ID bisnis pesanan dan kunci deterministik pemulihan tetap memakai format lama.
function recordId_(name) {
  // Mode E.1.6 tetap dapat dipakai sebelum hasil migrasi diaktifkan.
  if (!hvDbOperation_ || !databaseLayout_().logId) { return id_(); }
  if (!HV_SCHEMA[name] || !HV_SCHEMA[name].includes('id')) {
    throw new Error('Tabel tidak menggunakan ID internal.');
  }
  const props = PropertiesService.getScriptProperties();
  const key = 'HV_SEQ_' + databaseLayout_().mainId + '_' + name;
  const previous = props.getProperty(key);
  let highest = 100000;
  if (previous === null || previous === undefined) {
    const sheet = databaseSheet_(name);
    if (!sheet) { throw new Error('Tab ' + name + ' belum tersedia.'); }
    const count = sheet.getLastRow() - 1;
    const column = HV_SCHEMA[name].indexOf('id') + 1;
    if (count > 0) {
      sheet.getRange(2, column, count, 1).getValues().forEach(function (row) {
        if (/^[1-9]\d{5}$/.test(String(row[0]))) { highest = Math.max(highest, Number(row[0])); }
      });
    }
  } else {
    highest = Number(previous);
    if (!Number.isInteger(highest) || highest < 100000) {
      throw new Error('Urutan ID tabel ' + name + ' tidak valid.');
    }
  }
  if (highest >= 999999) { throw new Error('ID enam digit untuk ' + name + ' sudah habis.'); }
  const next = String(highest + 1);
  props.setProperty(key, next);
  return next;
}

// Jenis kolom tanggal mengikuti skema; kolom lain tidak diubah formatnya.
function temporalKind_(key) {
  if (['opens', 'closes', 'time'].includes(key)) { return 'time'; }
  if (key === 'date') { return 'date'; }
  return /(?:At|Deadline)$/.test(key) ? 'timestamp' : '';
}

function temporalFormat_(kind) {
  return { time: '@', date: 'dd/MM/yyyy', timestamp: 'dd/MM/yyyy HH:mm' }[kind];
}

// Jam Sheets memakai tanggal dasar 1899 dan offset historis, bukan tanggal transaksi.
function sheetTime_(value, display, timezone) {
  const match = String(display || value).trim()
    .match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?\s*(AM|PM)?$/i);
  if (match) {
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    if (match[3]) {
      if (hour < 1 || hour > 12) { return value; }
      hour = hour % 12 + (match[3].toUpperCase() === 'PM' ? 12 : 0);
    }
    if (hour < 24 && minute < 60) {
      return String(hour).padStart(2, '0') + ':' + match[2];
    }
  }
  const date = value instanceof Date ? value :
    /^\d{4}-\d{2}-\d{2}T/.test(String(value)) ? new Date(value) : null;
  if (date && !isNaN(date.getTime())) {
    return Utilities.formatDate(date, timezone, 'HH:mm');
  }
  return value;
}

function sheetReadValue_(key, value, display, timezone) {
  const kind = temporalKind_(key);
  if (kind === 'time') { return sheetTime_(value, display, timezone); }
  if (value instanceof Date) {
    return kind === 'date'
      ? Utilities.formatDate(value, timezone, 'yyyy-MM-dd') : value.toISOString();
  }
  return value;
}

// Pemetaan khusus Products: nama kolom Sheets Indonesia, API tetap kompatibel.
const HV_PRODUCT_FIELD_MAP = {
  satuan: 'unit', unitUkuran: 'sizeUnit', nilaiUkuran: 'sizeValue', idProduk: 'code'
};
function internalSheetKey_(sheetName, header) {
  return sheetName === 'Products' ? (HV_PRODUCT_FIELD_MAP[header] || header) : header;
}

// API tetap memakai ISO UTC; Sheet memakai tanggal asli dengan tampilan 24 jam.
function sheetWriteValue_(key, value) {
  const kind = temporalKind_(key);
  if (typeof value === 'string' && value) {
    const date = kind === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? new Date(value + 'T00:00:00+08:00')
      : kind === 'timestamp' && /^\d{4}-\d{2}-\d{2}T/.test(value)
        ? new Date(value) : null;
    if (date && !isNaN(date.getTime())) { return date; }
  }
  return cell_(value);
}

function writeSheetRow_(sheet, row, headers, record) {
  const sheetName = sheet.getName();
  const range = sheet.getRange(row, 1, 1, headers.length);
  forgetRows_(sheetName);
  const formatsByColumn = headers.map(function (key) {
    const field = internalSheetKey_(sheetName, key);
    if ((field === 'id' || /Id$/.test(field)) && /^[1-9]\d{5}$/.test(String(record[field]))) {
      return '@';
    }
    return temporalFormat_(temporalKind_(field));
  });
  if (formatsByColumn.some(Boolean)) {
    const formats = range.getNumberFormats()[0];
    range.setNumberFormats([formatsByColumn.map(function (format, index) {
      return format || formats[index];
    })]);
  }
  range.setValues([headers.map(function (key) {
    return sheetWriteValue_(internalSheetKey_(sheetName, key), record[internalSheetKey_(sheetName, key)]);
  })]);
}

// Memperbaiki tampilan database yang sudah terpasang, tanpa membuat ulang data.
function formatHealthyVibesDates() {
  requireSetupAccess_();
  return withLock_(function () {
    const db = database_();
    const timezone = 'Asia/Makassar';
    db.setSpreadsheetTimeZone(timezone);
    db.setSpreadsheetLocale('id_ID');
    const logs = database_('AuditLog');
    if (logs.getId && db.getId && logs.getId() !== db.getId()) {
      logs.setSpreadsheetTimeZone(timezone);
      logs.setSpreadsheetLocale('id_ID');
    }
    Object.keys(HV_SCHEMA).forEach(function (name) {
      const sheet = databaseSheet_(name);
      if (!sheet) { return; }
      const headers = HV_SCHEMA[name];
      const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
      if (JSON.stringify(actual) !== JSON.stringify(headers)) {
        throw new Error('Kolom ' + name + ' berbeda; format dihentikan.');
      }
      headers.forEach(function (key, index) {
        const kind = temporalKind_(key);
        if (!kind) { return; }
        const count = sheet.getLastRow() - 1;
        if (count > 0) {
          const range = sheet.getRange(2, index + 1, count, 1);
          const values = range.getValues();
          const display = range.getDisplayValues();
          const formulas = range.getFormulas();
          const converted = values.map(function (row, position) {
            if (formulas[position][0]) { return [formulas[position][0]]; }
            const value = sheetReadValue_(key, row[0], display[position][0], timezone);
            return [sheetWriteValue_(key, value)];
          });
          range.setNumberFormat(temporalFormat_(kind));
          range.setValues(converted);
        }
      });
    });
    SpreadsheetApp.flush();
    console.info('Format tanggal dan jam selesai: DD/MM/YYYY dan HH:mm WITA.');
    return true;
  });
}

// Membaca baris sebagai objek; nomor baris hanya dipakai di backend.
function rows_(name) {
  const cache = hvDbOperation_ && databaseLayout_().logId ? hvDbOperation_.rows : null;
  if (cache && cache[name]) {
    return cache[name].map(function (row) { return Object.assign({}, row); });
  }
  const db = database_(name);
  const sheet = db.getSheetByName(name);
  if (cache && (!sheet || !sheet.getLastRow())) {
    throw new Error('Tabel ' + name + ' belum siap pada layout E.2.');
  }
  if (!sheet || sheet.getLastRow() < 2) {
    if (cache) { cache[name] = []; }
    return [];
  }
  const headers = HV_SCHEMA[name];
  const range = sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length);
  const display = headers.some(function (key) { return temporalKind_(key) === 'time'; })
    ? range.getDisplayValues() : null;
  const timezone = db.getSpreadsheetTimeZone();
  const records = range.getValues()
    .map(function (values, index) {
      const result = { _row: index + 2 };
      headers.forEach(function (key, position) {
        const value = values[position];
        const field = internalSheetKey_(name, key);
        const numericId = cache && typeof value === 'number' &&
          (field === 'id' || /Id$/.test(field));
        result[field] = numericId ? String(value) :
          sheetReadValue_(field, value, display && display[index][position], timezone);
      });
      return result;
    });
  if (cache) { cache[name] = records.map(function (row) { return Object.assign({}, row); }); }
  return records;
}

// Menghindari input pelanggan dibaca sebagai formula Google Sheets.
function cell_(value) {
  if (value === undefined || value === null) {
    return '';
  }
  if (typeof value === 'string' && /^[=+\-@]/.test(value)) {
    return "'" + value;
  }
  return value;
}

// Menambah satu baris mengikuti urutan kolom skema.
function append_(name, record) {
  const sheet = databaseSheet_(name);
  if (!sheet) {
    throw new Error('Tab ' + name + ' belum ada. Jalankan installHealthyVibes dari editor Google Apps Script untuk melengkapi database.');
  }
  const row = sheet.getLastRow() + 1;
  writeSheetRow_(sheet, row, HV_SCHEMA[name], record);
  return Object.assign({}, record, { _row: row });
}

// Mengubah kolom yang dikenal saja, tanpa menulis objek tak dikenal ke database.
function patch_(name, record, changes) {
  const merged = Object.assign({}, record, changes);
  const sheet = databaseSheet_(name);
  if (!sheet) {
    throw new Error('Tab ' + name + ' belum ada. Jalankan installHealthyVibes dari editor Google Apps Script untuk melengkapi database.');
  }
  writeSheetRow_(sheet, record._row, HV_SCHEMA[name], merged);
  return merged;
}

// Serialisasi operasi stok, pembayaran dan akun untuk mencegah perubahan bersamaan.
function withLock_(operation) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    throw new Error('Sistem sedang memproses pesanan lain. Silakan coba kembali.');
  }
  hvDbOperation_ = { layout: null, books: Object.create(null), rows: Object.create(null) };
  try {
    return operation();
  } finally {
    try {
      if (hvDbOperation_.dirty && hvDbOperation_.layout && hvDbOperation_.layout.logId) {
        SpreadsheetApp.flush();
      }
    } finally {
      hvDbOperation_ = null;
      lock.releaseLock();
    }
  }
}

// Membaca konfigurasi toko tanpa membagikan Script Properties atau rahasia.
function settings_() {
  const result = {};
  rows_('Settings').forEach(function (row) {
    result[row.key] = String(row.value);
  });
  return result;
}

// Menulis pengaturan satu per satu; tidak dipakai untuk rahasia keamanan.
function setSetting_(key, value) {
  const record = rows_('Settings').find(function (row) { return row.key === key; });
  if (record) {
    patch_('Settings', record, { value: String(value) });
  } else {
    append_('Settings', { key: key, value: String(value) });
  }
}

// ID untuk relasi data saja; ID ini bukan bukti hak akses.
function id_() {
  return Utilities.getUuid();
}

function now_() {
  return new Date().toISOString();
}

// Menolak teks kosong dan input yang terlalu panjang.
function text_(value, label, maximum, optional) {
  const result = String(value === undefined ? '' : value).trim();
  if ((!result && !optional) || result.length > maximum) {
    throw new Error(label + ' tidak valid.');
  }
  return result;
}

// Semua nominal uang dan jumlah produk berupa bilangan bulat aman.
function integer_(value, label, minimum, maximum) {
  if (value === '' || value === null || value === undefined) {
    throw new Error(label + ' wajib diisi.');
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(label + ' tidak valid.');
  }
  return number;
}

function active_(value) {
  return value === true || String(value) === 'true';
}

// Menulis jejak tindakan tanpa password, token, atau seluruh data pelanggan.
function audit_(actor, action, entityId, detail) {
  append_('AuditLog', {
    id: recordId_('AuditLog'),
    createdAt: now_(),
    actorId: actor ? actor.id : 'CUSTOMER',
    action: action,
    entityId: entityId,
    detail: text_(detail || '', 'Catatan audit', 1000, true)
  });
}

// Hanya tabel yang membutuhkan tampilan umum boleh dilepas lewat fungsi ini.
function publicRecord_(record, fields) {
  const result = {};
  fields.forEach(function (key) { result[key] = record[key]; });
  return result;
}

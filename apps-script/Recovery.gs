// Manifest lama memuat satu Spreadsheet. Versi 2 menambahkan salinan log.
function validBackupManifest_(manifest, backup) {
  return manifest && manifest.databaseId && manifest.databaseId === backup.databaseFileId &&
    Array.isArray(manifest.files) &&
    (manifest.version === 1 || (manifest.version === 2 && manifest.logDatabaseId &&
      (!backup.logFileId || backup.logFileId === manifest.logDatabaseId) && manifest.logDatabaseId !== manifest.databaseId));
}

// Progres privat, terikat token sesi dan ID operasi acak; cache tidak mengubah database.
function backupProgressKey_(token, data) {
  if (!/^[a-f0-9-]{36}$/i.test(String(data.progressId || '')) || !token) return '';
  return 'hv-progress-' + digest_(String(token) + ':' + data.progressId);
}
function backupProgressWriter_(token, data) {
  const key = backupProgressKey_(token, data);
  return function (percent) {
    if (key) { try { CacheService.getScriptCache().put(key, String(percent), 600); } catch (e) {} }
  };
}
function readBackupProgress_(token, data) {
  const key = backupProgressKey_(token, data);
  const value = key && CacheService.getScriptCache().get(key);
  return { percent: value ? Math.min(99, Math.max(0, Number(value) || 0)) : 0 };
}

// Daftar privat dari BackupLog; hanya backup selesai yang ditawarkan.
// Metadata Drive dibaca per halaman agar daftar besar tidak membebani runtime.
function listBackups_(data) {
  const query = String(data.query || '').trim().toLowerCase().slice(0, 100);
  const records = rows_('BackupLog').filter(function (row) {
    if (row.status !== 'COMPLETED' || !row.folderId || !row.databaseFileId) return false;
    const date = new Date(row.createdAt);
    const local = isNaN(date.getTime()) ? '' : Utilities.formatDate(date, 'Asia/Makassar', 'dd/MM/yyyy HH:mm');
    return !query || (String(row.createdAt) + ' ' + local).toLowerCase().includes(query);
  }).sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
  const offset = Math.max(0, Math.min(records.length, Math.floor(Number(data.offset) || 0)));
  const items = records.slice(offset, offset + 10).map(function (row) {
    const item = { folderId: row.folderId, createdAt: row.createdAt, name: 'BACKUP', available: false };
    try {
      const folder = DriveApp.getFolderById(row.folderId);
      item.name = folder.getName();
      const manifests = folder.getFilesByName('manifest.json');
      if (!manifests.hasNext() || folder.isTrashed()) return item;
      const manifest = JSON.parse(manifests.next().getBlob().getDataAsString());
      if (!validBackupManifest_(manifest, row) || (!!manifest.r04 !== !!databaseLayout_().r04)) return item;
      if (DriveApp.getFileById(manifest.databaseId).isTrashed()) return item;
      if (manifest.version === 2 && DriveApp.getFileById(manifest.logDatabaseId).isTrashed()) return item;
      item.fileCount = manifest.files.length + (manifest.version === 2 ? 2 : 1);
      item.available = true;
    } catch (error) { /* Backup tidak dapat diakses: jangan izinkan pemilihan. */ }
    return item;
  });
  return { items: items, offset: offset, total: records.length };
}

// Restore selalu ke salinan staging. ID produksi tidak pernah diganti otomatis.
function restoreStaging_(user, data, progress) {
  progress = progress || function () {};
  progress(5);
  const backup = rows_('BackupLog').find(function (row) {
    return row.folderId === data.folderId && row.status === 'COMPLETED';
  });
  if (!backup || data.confirmation !== 'RESTORE KE STAGING') {
    throw new Error('Pilih backup selesai dan ketik RESTORE KE STAGING.');
  }
  const source = DriveApp.getFolderById(backup.folderId);
  const manifests = source.getFilesByName('manifest.json');
  if (!manifests.hasNext()) {
    throw new Error('Manifest backup tidak ditemukan.');
  }
  const manifest = JSON.parse(manifests.next().getBlob().getDataAsString());
  if (!validBackupManifest_(manifest, backup) || !manifest.folders) {
    throw new Error('Manifest backup tidak sesuai.');
  }
  if (!!manifest.r04 !== !!databaseLayout_().r04)
    throw new Error('Gunakan versi aplikasi yang sesuai dengan backup. Backup sebelum R04 perlu dipulihkan di staging E2 lama.');
  progress(10);
  const destination = DriveApp.getFolderById(
    fresh_() ? databaseLayout_().rootId : PropertiesService.getScriptProperties().getProperty('ROOT_FOLDER_ID')
  ).createFolder('RESTORE-STAGING-' + now_().replace(/[:.]/g, '-'));
  const restored = DriveApp.getFileById(manifest.databaseId)
    .makeCopy('Healthy Vibes - STAGING', destination);
  const restoredLogs = manifest.version === 2 ? DriveApp.getFileById(manifest.logDatabaseId)
    .makeCopy('Healthy Vibes - TRANSLOG STAGING', destination) : null;
  progress(20);
  let copiedCount = 0;
  const mappings = {};
  const folders = {};
  Object.keys(manifest.folders).forEach(function (kind) {
    folders[kind] = destination.createFolder(kind).getId();
  });
  manifest.files.forEach(function (entry) {
    const copy = DriveApp.getFileById(entry.backupId)
      .makeCopy(entry.name, DriveApp.getFolderById(folders[entry.kind]));
    mappings[entry.originalId] = copy.getId();
    progress(20 + Math.floor(60 * ++copiedCount / Math.max(1, manifest.files.length)));
  });
  progress(80);
  const db = SpreadsheetApp.openById(restored.getId());
  const logDb = restoredLogs ? SpreadsheetApp.openById(restoredLogs.getId()) : db;
  const history = logDb.getSheetByName('BackupLog');
  if (history && history.getLastRow() > 1) {
    const count = history.getLastRow() - 1;
    const status = history.getRange(2, HV_SCHEMA.BackupLog.indexOf('status') + 1, count, 1);
    status.setValues(status.getValues().map(function (row) {
      return [row[0] === 'COMPLETED' ? 'ARCHIVED' : row[0]];
    }));
  }
  // Backup lama dibersihkan pada salinan staging, tanpa menyentuh produksi.
  if (manifest.r04) {
    inspectDatabaseTables_(n=>(HV_LOG_TABLES.includes(n)?logDb:db).getSheetByName(n),true);
  } else {
  removeShippingConfirmation_(db);
  removeLegacyOrderAccessColumn_(db);
  extendAccountSchema_(db);
  extendOrderAccountSchema_(db);
  extendSchemaColumns_(db, 'Categories');
  extendSchemaColumns_(db, 'Products');
  normalizeProductUnits_(db);
  assignMasterCodes_(db);
  }
  const resets = db.getSheetByName('PasswordResets') || db.insertSheet('PasswordResets');
  if (!resets.getLastRow()) {
    resets.getRange(1, 1, 1, HV_SCHEMA.PasswordResets.length).setValues([HV_SCHEMA.PasswordResets]);
  } else if (resets.getLastRow() > 1) {
    // Tautan reset produksi tidak boleh tetap aktif dalam salinan staging.
    resets.getRange(2, HV_SCHEMA.PasswordResets.indexOf('usedAt') + 1, resets.getLastRow() - 1, 1)
      .setValues(Array.from({ length: resets.getLastRow() - 1 }, function () { return [now_()]; }));
  }
  // Relasi berkas diperbarui agar staging tidak menunjuk berkas produksi.
  [
    ['Products', 'photoFileId'],
    ['Orders', 'invoiceFileId'],
    ['Files', 'driveFileId']
  ].forEach(function (pair) {
    const sheet = db.getSheetByName(pair[0]);
    if (!sheet || sheet.getLastRow() < 2) {
      return;
    }
    const column = HV_SCHEMA[pair[0]].indexOf(pair[1]) + 1;
    const range = sheet.getRange(2, column, sheet.getLastRow() - 1, 1);
    range.setValues(range.getValues().map(function (row) {
      return [row[0] ? mappings[row[0]] || '' : ''];
    }));
  });
  const settings = db.getSheetByName('Settings');
  const values = settings.getRange(2, 1, settings.getLastRow() - 1, 2).getValues();
  values.forEach(function (row) {
    if (row[0] === 'ordersEnabled') {
      row[1] = 'false';
    }
    if (row[0] === 'logoFileId' || row[0] === 'qrisFileId') {
      row[1] = mappings[row[1]] || '';
    }
  });
  settings.getRange(2, 1, values.length, 2).setValues(values);
  const sessions = db.getSheetByName('Sessions');
  if (sessions.getLastRow() > 1) {
    sessions.getRange(2, HV_SCHEMA.Sessions.indexOf('revoked') + 1, sessions.getLastRow() - 1, 1)
      .setValues(Array.from({ length: sessions.getLastRow() - 1 }, function () { return [true]; }));
  }
  progress(95);
  const stagingConfig = {
    DATABASE_ID: restored.getId(),
    ROOT_FOLDER_ID: destination.getId(),
    folders: folders,
    note: 'Rahasia keamanan tidak ada di backup. Pasang hanya pada project staging terpisah.'
  };
  if (restoredLogs) {
    if (manifest.fresh) {
      ['BACKUP','ARSIP'].forEach(kind=>{ folders[kind] = destination.createFolder(kind).getId(); });
    }
    stagingConfig.counterProperties = databaseCounterProperties_(restored.getId(), manifest.counters);
    stagingConfig[manifest.r04 ? 'HV_R04_LAYOUT' : 'HV_DATABASE_LAYOUT'] = JSON.stringify({
      mainId: restored.getId(), logId: restoredLogs.getId(), fresh: !!manifest.fresh, r04: !!manifest.r04, folders, rootId:destination.getId()
    });
  }
  SpreadsheetApp.flush();
  destination.createFile('konfigurasi-staging.json', JSON.stringify(stagingConfig), 'application/json');
  audit_(user, 'RESTORE_STAGING', backup.id, 'Produksi tidak diubah.');
  return {
    databaseUrl: db.getUrl(),
    folderName: destination.getName(),
    completedAt: now_(),
    folderUrl: 'https://drive.google.com/drive/folders/' + destination.getId()
  };
}

// Opsional: dijalankan pemilik setelah uji backup berhasil, bukan saat install.
function enableDailyBackup_() {
  const existing = ScriptApp.getProjectTriggers().some(function (trigger) {
    return trigger.getHandlerFunction() === 'dailyBackup_';
  });
  if (!existing) {
    ScriptApp.newTrigger('dailyBackup_')
      .timeBased()
      .atHour(2)
      .everyDays(1)
      .inTimezone('Asia/Makassar')
      .create();
  }
  return 'Backup harian aktif sekitar pukul 02 WITA; pantau BackupLog.';
}

function dailyBackup_() {
  return withLock_(function () {
    return backup_({ id: 'SYSTEM' });
  });
}

// E.2: audit baca saja, dijalankan oleh pemilik dari editor Apps Script.
// Tidak menampilkan ID, kontak, token, atau isi record dalam log.
function auditHealthyVibesE2() {
  requireSetupAccess_();
  return withLock_(function () {
    databaseLayout_();
    const result = Object.keys(HV_SCHEMA).map(function (name) {
      const sheet = databaseSheet_(name);
      const expected = HV_SCHEMA[name];
      if (!sheet || !sheet.getLastRow()) return { table: name, missing: true };
      const actual = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
      const count = sheet.getLastRow() - 1;
      const key = name === 'Settings' && !expected.includes('id') ? 'key' : 'id';
      const col = actual.indexOf(key);
      const ids = col >= 0 && count ? sheet.getRange(2, col + 1, count, 1).getValues().map(function (r) { return String(r[0]); }) : [];
      const nonempty = ids.filter(Boolean);
      return { table: name, rows: count, schemaMatches: JSON.stringify(actual) === JSON.stringify(expected),
        missingKeys: count - nonempty.length, duplicateKeys: nonempty.length - new Set(nonempty).size,
        sixDigitIds: key === 'id' ? nonempty.filter(function (v) { return /^[1-9][0-9]{5}$/.test(v); }).length : null };
    });
    console.info(JSON.stringify(result));
    return result;
  });
}

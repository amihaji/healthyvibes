// Hanya tabel master berikut yang dapat diedit lewat menu pengelola.
const HV_MASTER_ROLES = {
  Categories: ['Admin', 'Operator'],
  Products: ['Admin', 'Operator'],
  ReadyStock: ['Admin', 'Operator'],
  PreorderCapacity: ['Admin', 'Operator'],
  Discounts: ['Admin', 'Operator'],
  Vouchers: ['Admin', 'Operator'],
  ServiceHours: ['Admin', 'Operator'],
  ServiceAreas: ['Admin', 'Operator'],
  ShippingRates: ['Admin', 'Operator'],
  Users: ['Admin']
};

function saveMaster_(user, data) {
  const table = data.table;
  if (!HV_MASTER_ROLES[table] || !HV_MASTER_ROLES[table].includes(user.role)) {
    throw new Error('Anda tidak berwenang mengubah tabel ini.');
  }
  requireMenu_(user, table, true);
  const input = data.record || {};
  const old = rows_(table).find(function (row) { return row.id === input.id; });
  const record = Object.assign({}, old || {}, { id: old ? old.id : recordId_(table) });
  const active = input.active !== false;
  record.active = active;
  record.updatedAt = now_();

  if (['Categories', 'ServiceAreas', 'ShippingRates'].includes(table)) {
    record.name = text_(input.name, 'Nama', 100);
    if (rows_(table).some(function (row) {
      return row.id !== record.id && row.name.toLowerCase() === record.name.toLowerCase();
    })) {
      throw new Error('Nama sudah digunakan.');
    }
  }
  if (table === 'ShippingRates') {
    record.price = integer_(input.price, 'Biaya pengiriman', 0, 1000000);
  }
  if (table === 'Products') {
    record.name = text_(input.name, 'Nama produk', 100);
    record.description = text_(input.description || '', 'Deskripsi', 500, true);
    record.price = integer_(input.price, 'Harga', 1, 1000000000);
    record.categoryId = text_(input.categoryId, 'Kategori', 100);
    // Payload lama boleh tidak mengirim kolom baru; pilihan yang tersimpan tetap dipertahankan.
    record.unit = text_(input.unit === undefined ? record.unit || '' : input.unit, 'Satuan', 20, true);
    record.sizeUnit = text_(input.sizeUnit === undefined ? record.sizeUnit || '' : input.sizeUnit, 'Ukuran', 20, true);
    if (record.unit === 'Slace') { record.unit = 'Slice'; }
    if (record.unit && !['Biji', 'Slice', 'Paket', 'Loyang', 'Cup', 'Botol'].includes(record.unit)) {
      throw new Error('Satuan harus Biji, Slice, Paket, Loyang, Cup, atau Botol.');
    }
    if (record.sizeUnit && !['ml', 'gr'].includes(record.sizeUnit)) {
      throw new Error('Ukuran harus ml atau gr.');
    }
    const sizeValue = input.sizeValue === undefined ? record.sizeValue ?? '' : input.sizeValue;
    if (sizeValue === '' || typeof sizeValue === 'string' && !sizeValue.trim()) {
      record.sizeValue = '';
    } else {
      if (!['string', 'number'].includes(typeof sizeValue) ||
        !Number.isFinite(Number(sizeValue)) || Number(sizeValue) <= 0 || Number(sizeValue) > 1000000000) {
        throw new Error('Nilai ukuran harus angka positif, maksimal 1000000000.');
      }
      if (!record.sizeUnit) { throw new Error('Pilih ml atau gr untuk nilai ukuran.'); }
      record.sizeValue = Number(sizeValue);
    }
    if (!rows_('Categories').some(function (row) {
      return row.id === record.categoryId && active_(row.active);
    })) {
      throw new Error('Kategori tidak aktif.');
    }
    // Photo ID hanya boleh berasal dari unggahan aplikasi untuk produk ini.
    if (input.photoFileId) {
      const file = rows_('Files').find(function (row) {
        return row.driveFileId === input.photoFileId &&
          row.productId === record.id && row.kind === 'PRODUK';
      });
      if (!file) {
        throw new Error('Foto tidak berasal dari unggahan produk ini.');
      }
      record.photoFileId = input.photoFileId;
    }
  }
  if (['ReadyStock', 'PreorderCapacity', 'Discounts'].includes(table)) {
    record.productId = text_(input.productId, 'Produk', 100);
    if (!rows_('Products').some(function (row) { return row.id === record.productId; })) {
      throw new Error('Produk tidak ditemukan.');
    }
  }
  if (['ReadyStock', 'PreorderCapacity'].includes(table)) {
    record.capacity = integer_(input.capacity, 'Kapasitas', 0, 1000000);
    if (table === 'PreorderCapacity') {
      record.date = text_(input.date, 'Tanggal', 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(record.date)) {
        throw new Error('Tanggal harus YYYY-MM-DD.');
      }
    }
    const duplicate = rows_(table).find(function (row) {
      return row.id !== record.id && row.productId === record.productId &&
        (table === 'ReadyStock' || row.date === record.date);
    });
    if (duplicate) {
      throw new Error('Gunakan edit pada stok/kuota yang sudah ada.');
    }
    if (record.capacity < usedCapacity_(record.id, rows_('Orders'),table==='ReadyStock'?'DIRECT':'PREORDER')) {
      throw new Error('Kapasitas tidak boleh di bawah jumlah yang telah ditahan/terpakai.');
    }
  }
  if (['Discounts', 'Vouchers'].includes(table)) {
    if (!['PERCENT', 'AMOUNT'].includes(input.type)) {
      throw new Error('Jenis promo tidak valid.');
    }
    record.type = input.type;
    record.value = integer_(
      input.value, 'Nilai promo', 1, input.type === 'PERCENT' ? 100 : 1000000000
    );
    record.startsAt = new Date(text_(input.startsAt, 'Mulai', 40)).toISOString();
    record.endsAt = new Date(text_(input.endsAt, 'Akhir', 40)).toISOString();
    if (record.endsAt <= record.startsAt) {
      throw new Error('Akhir promo harus setelah mulai.');
    }
    if (table === 'Discounts' && active && rows_('Discounts').some(function (row) {
      return row.id !== record.id && row.productId === record.productId &&
        active_(row.active) && row.startsAt <= record.endsAt && row.endsAt >= record.startsAt;
    })) {
      throw new Error('Periode diskon produk bertumpuk.');
    }
    if (table === 'Vouchers') {
      record.code = text_(input.code, 'Kode', 40).toUpperCase();
      if (!/^[A-Z0-9_-]+$/.test(record.code)) {
        throw new Error('Kode hanya huruf, angka, tanda - dan _.');
      }
      if (rows_('Vouchers').some(function (row) {
        return row.id !== record.id && row.code === record.code;
      })) {
        throw new Error('Kode voucher sudah digunakan.');
      }
      record.minimum = integer_(input.minimum || 0, 'Minimum', 0, 1000000000);
      record.maximum = integer_(input.maximum || 0, 'Maksimum', 0, 1000000000);
      record.orderType = input.orderType;
      if (!['ALL', 'DIRECT', 'PREORDER'].includes(record.orderType)) {
        throw new Error('Jenis pesanan voucher tidak valid.');
      }
    }
  }
  if (table === 'ServiceHours') {
    record.weekday = integer_(input.weekday, 'Hari', 0, 6);
    record.opens = text_(input.opens, 'Jam buka', 5);
    record.closes = text_(input.closes, 'Jam tutup', 5);
    if (minutes_(record.closes) <= minutes_(record.opens)) {
      throw new Error('Jam tutup harus setelah jam buka pada hari yang sama.');
    }
    if (rows_('ServiceHours').some(function (row) {
      return row.id !== record.id && Number(row.weekday) === record.weekday;
    })) {
      throw new Error('Edit jadwal yang sudah ada untuk hari ini.');
    }
  }
  if (table === 'Users') {
    record.username = username_(input.username);
    record.name = text_(input.name, 'Nama', 100);
    record.role = input.role;
    if (!['Admin', 'Operator', 'Viewer', 'Konsumen'].includes(record.role)) {
      throw new Error('Level akun tidak valid.');
    }
    Object.assign(record, accountContact_(input, old));
    if (old && old.role === 'Admin' && active_(old.active) &&
      (record.role !== 'Admin' || !active || !userMenus_(record).includes('Users')) &&
      !rows_('Users').some(function (row) {
        return row.id !== record.id && row.role === 'Admin' && active_(row.active) &&
          !row.blockedAt && userMenus_(row).includes('Users');
      })) {
      throw new Error('Sedikitnya satu Admin aktif harus memiliki akses Setup User.');
    }
    if (rows_('Users').some(function (row) {
      return row.id !== record.id && row.username === record.username;
    })) {
      throw new Error('Username sudah digunakan.');
    }
    if (old && input.password) {
      throw new Error('Gunakan Reset untuk mengganti password akun yang sudah ada.');
    }
    if (!old) {
      record.passwordHash = bcrypt_().hashSync(password_(input.password), 12);
      record.mustChangePassword = true;
    }
    record.version = Number(old ? old.version : 0) + 1;
  }

  if (['Categories', 'Products'].includes(table)) {
    const categories = rows_('Categories');
    const scope = fresh_() ? databaseLayout_().mainId : PropertiesService.getScriptProperties().getProperty('DATABASE_ID');
    if (!scope) { throw new Error('Database belum dipasang.'); }
    const category = table === 'Categories' ? record :
      categories.find(function (row) { return row.id === record.categoryId; });
    const requested = table === 'Categories' ? text_(input.productPrefix || '', 'Awalan produk', 2, true).toUpperCase() : '';
    if (requested && !/^[A-Z]{2}$/.test(requested)) { throw new Error('Awalan produk harus 2 huruf A-Z.'); }
    if (category.productPrefix && requested && requested !== category.productPrefix) {
      throw new Error('Awalan kategori yang sudah tersimpan tidak dapat diubah.');
    }
    const prefix = category.productPrefix || requested || productPrefix_(category.name, categories);
    if (!/^[A-Z]{2}$/.test(prefix) || categories.some(function (row) {
      return row.id !== category.id && row.productPrefix === prefix;
    })) { throw new Error('Awalan produk sudah digunakan atau tidak valid.'); }
    const categoryCode = category.code || nextMasterCode_('HV', 2, categories, scope);
    if (table === 'Categories') {
      record.code = categoryCode;
      record.productPrefix = prefix;
    } else {
      record.code = record.code || nextMasterCode_(prefix, 3, rows_('Products'), scope);
      if (!category.code || !category.productPrefix) {
        patch_('Categories', category, { code: categoryCode, productPrefix: prefix });
      }
    }
  }

  if (old) {
    patch_(table, old, record);
  } else {
    append_(table, record);
  }
  audit_(user, 'SAVE_' + table, record.id, old ? 'Edit' : 'Tambah');
  return table === 'Users' ? userView_(record) : publicRecord_(record, HV_SCHEMA[table].map(function (key) { return internalSheetKey_(table, key); }));
}

// Penghapusan nyata hanya untuk master; relasi transaksi tidak boleh menjadi yatim.
function deleteMaster_(user, data) {
  const table = data.table;
  if (!Object.prototype.hasOwnProperty.call(HV_MASTER_ROLES, table) ||
    !HV_MASTER_ROLES[table].includes(user.role)) {
    throw new Error('Anda tidak berwenang menghapus tabel ini.');
  }
  requireMenu_(user, table, true);
  if (data.confirmed !== true) { throw new Error('Konfirmasi penghapusan diperlukan.'); }
  const record = rows_(table).find(function (row) { return row.id === data.id; });
  if (!record) { throw new Error('Record tidak ditemukan. Perbarui data terlebih dahulu.'); }
  const referenced = function (name, field) {
    return rows_(name).some(function (row) { return row[field] === record.id; });
  };
  let inUse = false;
  if (table === 'Categories') { inUse = referenced('Products', 'categoryId'); }
  if (table === 'Products') {
    inUse = ['ReadyStock', 'PreorderCapacity', 'Discounts', 'OrderItems', 'StockLedger']
      .some(function (name) { return referenced(name, 'productId'); }) ||
      rows_('Orders').some(function (order) {
        return JSON.parse(order.snapshotJson).items.some(function (item) { return item.productId === record.id; });
      });
  }
  if (table === 'ServiceAreas') { inUse = referenced('Orders', 'areaId'); }
  if (table === 'Users') { inUse = referenced('Orders', 'customerId'); }
  if (['ReadyStock', 'PreorderCapacity'].includes(table)) {
    inUse = rows_('StockLedger').some(row=>row.poolId===record.id && (!row.poolTable || row.poolTable===table)) || rows_('Orders').some(function (order) {
      if (order.type && order.type !== (table==='ReadyStock'?'DIRECT':'PREORDER')) return false;
      return JSON.parse(order.snapshotJson).items.some(function (item) { return item.poolId === record.id; });
    });
  }
  if (fresh_()) {
    if (table === 'Products') inUse = inUse || referenced('Files','productId');
    if (table === 'Users') inUse = inUse || [['Sessions','userId'],['PasswordResets','userId'],['Payments','verifiedBy'],['Files','uploadedBy']].some(pair=>referenced(pair[0],pair[1]));
  }
  if (inUse) {
    throw new Error('Record masih dipakai oleh produk, stok, atau pesanan. Hapus relasi master yang tidak dipakai dahulu, atau gunakan Edit untuk menonaktifkan data.');
  }
  if (table === 'Users') {
    if (record.id === user.id) { throw new Error('Akun yang sedang Anda gunakan tidak boleh dihapus.'); }
    if (record.role === 'Admin' && active_(record.active) && !rows_('Users').some(function (row) {
      return row.id !== record.id && row.role === 'Admin' && active_(row.active) &&
        !row.blockedAt && userMenus_(row).includes('Users');
    })) {
      throw new Error('Admin aktif terakhir tidak boleh dihapus.');
    }
    // Sesi akun yang dihapus tidak boleh tetap dipakai.
    rows_('Sessions').filter(function (row) { return row.userId === record.id; }).forEach(function (session) {
      patch_('Sessions', session, { revoked: true });
    });
  }
  // Nomor baris dibaca ulang di bawah lock API, bukan dipercaya dari browser.
  const sheet = databaseSheet_(table);
  forgetRows_(table);
  sheet.deleteRow(record._row);
  audit_(user, 'DELETE_' + table, record.id, 'Baris master dihapus.');
  return { id: record.id, deleted: true };
}

// Pengaturan operasional dapat disimpan belum lengkap, tetapi toko tidak dibuka.
function saveSettings_(user, data) {
  const values = data.values || {};
  Object.keys(values).forEach(function (key) {
    if (!(key in HV_DEFAULTS)) {
      throw new Error('Pengaturan tidak dikenal: ' + key);
    }
    if (['logoFileId', 'qrisFileId'].includes(key)) {
      throw new Error('Aset toko harus diunggah melalui menu upload.');
    }
    const value = text_(values[key], key, 2000, true);
    if (['intervalMinutes', 'preparationMinutes'].includes(key) && value) {
      integer_(value, key, key === 'intervalMinutes' ? 5 : 0, 1440);
    }
    if (key === 'discountRounding' && value &&
      !['UP', 'DOWN', 'NEAREST'].includes(value)) {
      throw new Error('Pembulatan tidak valid.');
    }
    if (['sessionIdleMinutes', 'sessionMaxHours', 'uploadMaxBytes', 'backupRetentionDays'].includes(key)) {
      integer_(value, key, 1, key === 'uploadMaxBytes' ? 5242880 : 1440);
    }
    if (key === 'ordersEnabled' &&
      !['true', 'false'].includes(value)) {
      throw new Error('Nilai aktif harus true atau false.');
    }
    if (key === 'maxVouchersPerOrder' && value !== '1') {
      throw new Error('Build ini mendukung satu voucher per pesanan.');
    }
    setSetting_(key, value);
  });
  const config = settings_();
  if (config.ordersEnabled === 'true') {
    try {
      requireAuthRuntime_();
      integer_(config.intervalMinutes, 'Interval', 5, 240);
      integer_(config.preparationMinutes, 'Persiapan', 0, 1440);
      rounded_(1, config.discountRounding);
      if (!config.address || !config.contact || !config.bankInstructions ||
        !rows_('ServiceHours').some(function (row) { return active_(row.active); })) {
        throw new Error('Alamat, kontak, pembayaran dan jadwal aktif wajib dilengkapi.');
      }
    } catch (error) {
      setSetting_('ordersEnabled', 'false');
      throw error;
    }
  }
  audit_(user, 'SAVE_SETTINGS', 'STORE', 'Pengaturan operasional diperbarui.');
  return config;
}

// Ambil hanya data menu aktif; hak akses dan kolom rahasia tetap dibatasi di server.
function adminData_(user, data) {
  const page = (data || {}).page || 'Dashboard';
  requireMenu_(user, page, false);
  const result = { user: userView_(user), tables: {}, settings: {} };
  const dependencies = {
    Dashboard: [], Pesanan: ['Orders', 'Files', 'Shipping'], Pengaturan: [], Backup: [],
    Laporan: ['Categories'], Products: ['Products', 'Categories'],
    ReadyStock: ['ReadyStock', 'Products'], PreorderCapacity: ['PreorderCapacity', 'Products'],
    Discounts: ['Discounts', 'Products']
  };
  const tables = dependencies[page] || [page];
  tables.forEach(function (name) {
    result.tables[name] = rows_(name).map(function (row) {
      if (name === 'Users') {
        return Object.assign(userView_(row), { active: active_(row.active) });
      }
      const fields = HV_SCHEMA[name].filter(function (key) {
        const sensitive = ['accessHash', 'requestHash', 'snapshotJson'];
        if (user.role === 'Viewer' && name === 'Orders') {
          sensitive.push('name', 'phone', 'address', 'areaId', 'cancelReason');
        }
        return !sensitive.includes(key);
      });
      const record = publicRecord_(row, fields.map(function (key) { return internalSheetKey_(name, key); }));
      if (name === 'Orders' && row.transactionState === 'COMMITTED') {
        Object.assign(record, orderAmounts_(row));
      }
      return record;
    });
  });
  // Sisa stok dihitung oleh server memakai aturan reservasi yang sama dengan katalog.
  if (page === 'ReadyStock') {
    const orders = rows_('Orders');
    result.tables.ReadyStock.forEach(function (stock) {
      stock.remaining = Math.max(0, Number(stock.capacity) - usedCapacity_(stock.id, orders,page==='ReadyStock'?'DIRECT':'PREORDER'));
    });
  }
  // Kuota preorder memakai reservasi yang sama dengan katalog dan ReadyStock.
  if (page === 'PreorderCapacity') {
    const orders = rows_('Orders');
    result.tables.PreorderCapacity.forEach(function (stock) {
      stock.remaining = Math.max(0, Number(stock.capacity) - usedCapacity_(stock.id, orders,page==='ReadyStock'?'DIRECT':'PREORDER'));
    });
  }
  if (page === 'Pengaturan') {
    result.settings = settings_();
  }
  if (page === 'Dashboard') {
    result.kpi = adminSummary_();
  }
  return result;
}

// Ringkasan dihitung sekali tanpa menyusun detail laporan atau membaca ulang pesanan.
function adminSummary_() {
  const orders = rows_('Orders').filter(function (order) {
    return order.transactionState === 'COMMITTED' && order.fulfillment !== 'EXPIRED';
  });
  const ids = new Set(orders.map(function (order) { return order.id; }));
  const payments = rows_('Payments').reduce(function (sum, row) {
    return sum + (ids.has(row.orderId) ? Number(row.amount) || 0 : 0);
  }, 0);
  const categories = rows_('Categories');
  const products = rows_('Products');
  const items = rows_('OrderItems');
  const byProduct = new Map(products.map(function (product) { return [product.id, product]; }));
  const byCategory = new Map(categories.map(function (category) { return [category.id, category.name]; }));
  const categoryTotals = new Map();
  const productTotals = new Map();
  const preorderTotals = new Map();
  const today = clock_().date;
  // Gunakan kategori saat transaksi, sama dengan filter laporan.
  const historical = new Map();
  orders.forEach(function (order) {
    const snapshot = JSON.parse(order.snapshotJson || '{}');
    historical.set(order.id, new Map((snapshot.items || []).map(item => [item.productId,item.categoryId])));
  });
  const validOrders = new Map(orders.filter(function (order) {
    return order.fulfillment !== 'CANCELLED';
  }).map(function (order) { return [order.id, order]; }));
  items.forEach(function (item) {
    const order = validOrders.get(item.orderId);
    if (!order) { return; }
    const product = byProduct.get(item.productId);
    const categoryId = historical.get(order.id).get(item.productId) || (product ? product.categoryId : '');
    const category = byCategory.get(categoryId) || 'Kategori tidak diketahui';
    const amount = Number(item.subtotal) || 0;
    const quantity = Number(item.quantity) || 0;
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + amount);
    const name = item.name || (product ? product.name : item.productId) || 'Produk tidak diketahui';
    productTotals.set(name, (productTotals.get(name) || 0) + quantity);
    if (order.type === 'PREORDER' && order.date === today) {
      preorderTotals.set(name, (preorderTotals.get(name) || 0) + quantity);
    }
  });
  // Grafik 12 bulan terakhir berdasarkan tanggal pembuatan transaksi (WITA).
  // Pesanan dibatalkan tidak dihitung; nominal adalah total tagihan, bukan uang diterima.
  const monthKeys = [];
  const monthly = new Map();
  const currentMonth = clock_().date.slice(0, 7);
  const [currentYear, currentNumber] = currentMonth.split('-').map(Number);
  for (let offset = 11; offset >= 0; offset--) {
    const key = new Date(Date.UTC(currentYear, currentNumber - 1 - offset, 1)).toISOString().slice(0, 7);
    monthKeys.push(key);
    monthly.set(key, { month: key, amount: 0, units: 0 });
  }
  const monthlyOrders = new Map();
  orders.forEach(function (order) {
    if (order.fulfillment === 'CANCELLED' || !order.createdAt) { return; }
    const date = new Date(order.createdAt);
    if (isNaN(date.getTime())) { return; }
    const key = clock_(date).date.slice(0, 7);
    if (!monthly.has(key)) { return; }
    monthly.get(key).amount += Number(order.total) || 0;
    monthlyOrders.set(order.id, key);
  });
  items.forEach(function (item) {
    const key = monthlyOrders.get(item.orderId);
    if (key) { monthly.get(key).units += Number(item.quantity) || 0; }
  });
  function series(map, limit, valueName) {
    return Array.from(map, function (entry) {
      return { name: entry[0], [valueName || 'value']: entry[1] };
    }).sort(function (left, right) {
      return right[valueName || 'value'] - left[valueName || 'value'];
    }).slice(0, limit || undefined);
  }
  return {
    orders: orders.length, payments: payments,
    pending: orders.filter(function (order) { return order.paymentStatus !== 'PAID'; }).length,
    newOrders: orders.filter(function (order) { return order.fulfillment === 'NEW'; }).length,
    preorderToday: orders.filter(function (order) {
      return order.type === 'PREORDER' && order.date === today && order.fulfillment !== 'CANCELLED';
    }).length,
    byCategory: series(categoryTotals), topProducts: series(productTotals, 5),
    monthlyTransactions: monthKeys.map(function (key) { return monthly.get(key); }),
    preorderProducts: series(preorderTotals, undefined, 'quantity')
  };
}

// Pembayaran mencakup ongkir baru; pengembalian historis tetap dihitung untuk kas lama.
function report_(user, data) {
  const orders = rows_('Orders').filter(function (row) {
    const date = clock_(new Date(row.createdAt)).date;
    return row.transactionState === 'COMMITTED' &&
      (!data.from || date >= data.from) && (!data.to || date <= data.to) &&
      (!data.type || row.type === data.type) &&
      (!data.status || row.fulfillment === data.status) &&
      (!data.categoryId || JSON.parse(row.snapshotJson).items.some(function (item) {
        return item.categoryId === data.categoryId;
      }));
  });
  const payments = rows_('Payments');

  const rows = orders.map(function (order) {
    const paid = payments.filter(function (row) { return row.orderId === order.id; })
      .reduce(function (sum, row) { return sum + Number(row.amount); }, 0);

    const amounts = orderAmounts_(order);
    return {
      nomor: order.id,
      waktuWita: Utilities.formatDate(new Date(order.createdAt), 'Asia/Makassar', 'dd/MM/yyyy HH:mm'),
      jenis: order.type,
      penerimaan: order.receipt,
      produk: JSON.parse(order.snapshotJson).items.map(function (item) {
        return item.name + ' x ' + item.quantity;
      }).join('; '),
      subtotal: Number(order.subtotal),
      voucher: Number(order.voucherDiscount),
      produkSetelahDiskon: amounts.productTotal,
      pengiriman: amounts.shippingProvider,
      ongkirDalamTagihan: amounts.shippingFee,
      tagihan: Number(order.total),
      pembayaran: paid,
      sisaKas: paid,
      status: order.fulfillment
    };
  });
  return {
    rows: rows,
    summary: {
      orders: rows.length,
      payments: rows.reduce(function (sum, row) { return sum + row.pembayaran; }, 0),
      pending: orders.filter(function (order) { return order.fulfillment !== 'EXPIRED' && order.paymentStatus !== 'PAID'; }).length
    }
  };
}

function saveShipping_(user, data) {
  const order = rows_('Orders').find(function (row) { return row.id === data.orderId; });
  if (!order || ['EXPIRED','CANCELLED','COMPLETED'].includes(order.fulfillment) || order.receipt !== 'DELIVERY') {
    throw new Error('Bukan pesanan antar.');
  }
  const old = rows_('Shipping').find(function (row) { return row.orderId === order.id; });
  const amounts = orderAmounts_(order);
  const record = {
    id: old ? old.id : recordId_('Shipping'),
    orderId: order.id,
    provider: amounts.shippingIncluded ? amounts.shippingProvider : old ? old.provider : 'Pengiriman pesanan lama',
    fee: amounts.shippingIncluded ? amounts.shippingFee : old ? old.fee : 0,
    courier: text_(data.courier || '', 'Kurir', 100, true),
    tracking: text_(data.tracking || '', 'Pelacakan', 200, true),
    updatedAt: now_()
  };
  if (old) {
    patch_('Shipping', old, record);
  } else {
    append_('Shipping', record);
  }
  audit_(user, 'SHIPPING', order.id, 'Data kurir diperbarui; tarif pesanan tidak diubah.');
  return true;
}

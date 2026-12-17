// Menyiapkan harga dan kuota dari server; harga dari browser selalu diabaikan.
function quote_(data) {
  if (typeof databaseLayout_==='function' && databaseLayout_().r04 && settings_().ordersEnabled!=='true') throw new Error('Toko belum membuka pemesanan.');
  const config = settings_();
  const available = slots_(data.type, config, rows_('ServiceHours'));
  if (data.date !== available.date || available.times.indexOf(data.time) < 0) {
    throw new Error('Waktu tidak tersedia lagi. Pilih ulang jadwal.');
  }
  if (['PICKUP', 'DELIVERY'].indexOf(data.receipt) < 0) {
    throw new Error('Cara penerimaan tidak valid.');
  }
  let shipping = null;
  if (data.receipt === 'DELIVERY') {
    const rate = rows_('ShippingRates').find(function (row) {
      return row.id === data.shippingRateId && active_(row.active);
    });
    if (!rate) { throw new Error('Pilih biaya pengiriman yang masih aktif.'); }
    shipping = {
      id: rate.id, provider: rate.name, fee: integer_(rate.price, 'Biaya pengiriman', 0, 1000000),
      included: true
    };
  }
  if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50) {
    throw new Error('Keranjang tidak valid.');
  }
  const products = rows_('Products');
  const discounts = rows_('Discounts');
  const orders = rows_('Orders');
  const seen = {};
  const items = data.items.map(function (input) {
    const product = products.find(function (row) {
      return row.id === input.productId && active_(row.active);
    });
    if (!product || seen[product.id]) {
      throw new Error('Produk tidak tersedia atau terdapat item ganda.');
    }
    seen[product.id] = true;
    const quantity = integer_(input.quantity, 'Jumlah', 1, 100);
    const pool = pool_(product.id, data.type, data.date);
    if (Number(pool.capacity) - usedCapacity_(pool.id, orders, data.type) < quantity) {
      throw new Error('Ketersediaan ' + product.name + ' tidak mencukupi.');
    }
    const discount = discounts.find(function (row) {
      return row.productId === product.id && validPeriod_(row);
    });
    const original = Number(product.price);
    let cut = 0;
    if (discount) {
      cut = discount.type === 'PERCENT'
        ? original * Number(discount.value) / 100
        : Number(discount.value);
      cut = Math.min(original, rounded_(cut, config.discountRounding));
    }
    return {
      productId: product.id,
      categoryId: product.categoryId,
      name: product.name,
      quantity: quantity,
      originalPrice: original,
      unitPrice: original - cut,
      discountAmount: cut,
      hasDiscount: Boolean(discount),
      poolId: pool.id
    };
  });
  const code = text_(data.voucherCode || '', 'Voucher', 40, true).toUpperCase();
  let voucher = null;
  if (code) {
    voucher = rows_('Vouchers').find(function (row) {
      return row.code === code && validPeriod_(row) &&
        (row.orderType === 'ALL' || row.orderType === data.type);
    });
    if (!voucher) {
      throw new Error('Voucher tidak berlaku.');
    }
  }
  const priced = calculate_(items, voucher, config);
  return Object.assign({}, priced, {
    items: items, voucherCode: code, shipping: shipping, productTotal: priced.total,
    shippingFee: shipping ? shipping.fee : 0,
    total: priced.total + (shipping ? shipping.fee : 0)
  });
}

// Menyelesaikan tulisan anak yang terputus tanpa membuat reservasi kedua.
function finishOrder_(order) {
  const snapshot = JSON.parse(order.snapshotJson);
  if (fresh_()) {
    const itemKeys = new Set(rows_('OrderItems').map(r=>r.lineKey));
    const ledgerKeys = new Set(rows_('StockLedger').map(r=>r.lineKey));
    const items = [], ledger = [];
    snapshot.items.forEach((item,i)=>{
      const lineKey = order.id + ':' + i;
      if (!itemKeys.has(lineKey)) items.push(Object.assign({},item,{
        lineKey, orderId:order.id, subtotal:item.quantity*item.unitPrice
      }));
      if (!ledgerKeys.has(lineKey)) ledger.push({
        lineKey, orderId:order.id, productId:item.productId,
        poolId:item.poolId, poolTable:order.type==='PREORDER'?'PreorderCapacity':'ReadyStock', quantity:item.quantity, state:labelStokR05_(order.fulfillment || 'NEW'), createdAt:order.createdAt
      });
    });
    allocateIds_('OrderItems',items.length).forEach((id,i)=>{items[i].id=id;});
    allocateIds_('StockLedger',ledger.length).forEach((id,i)=>{ledger[i].id=id;});
    batchAppend_('OrderItems',items);
    batchAppend_('StockLedger',ledger);
  } else snapshot.items.forEach(function (item, index) {
    const key = order.id + ':' + index;
    if (!rows_('OrderItems').some(function (row) { return row.id === key; })) {
      append_('OrderItems', Object.assign({}, item, {
        id: key,
        orderId: order.id,
        subtotal: item.quantity * item.unitPrice
      }));
    }
    if (!rows_('StockLedger').some(function (row) { return row.id === key; })) {
      append_('StockLedger', {
        id: key,
        orderId: order.id,
        productId: item.productId,
        poolId: item.poolId,
        quantity: item.quantity,
        state: labelStokR05_(order.fulfillment || 'NEW'),
        createdAt: order.createdAt
      });
    }
  });
  // Pilihan ongkir disimpan dari snapshot; pemulihan tidak mengambil tarif terbaru.
  if (snapshot.shipping && !rows_('Shipping').some(function (row) { return row.orderId === order.id; })) {
    append_('Shipping', {
      id: fresh_() ? recordId_('Shipping') : order.id + ':shipping', orderId: order.id,
      provider: snapshot.shipping.provider, fee: snapshot.shipping.fee,
      courier: '', tracking: '', updatedAt: order.createdAt
    });
  }
  SpreadsheetApp.flush();
  return patch_('Orders', order, { transactionState: 'COMMITTED' });
}

function recoverOrders_() {
  rows_('Orders').filter(function (row) {
    return row.transactionState === 'PREPARING';
  }).forEach(finishOrder_);
}

// Dipanggil di dalam lock transaksi; nomor yang teralokasi tidak dipakai ulang.
function nextOrderId_(stamp, orders) {
  if (!LockService.getScriptLock().hasLock()) {
    throw new Error('Pembuatan nomor pesanan harus berada dalam lock transaksi.');
  }
  const date = clock_(new Date(stamp)).date;
  const parts = date.split('-');
  const prefix = 'HV-' + parts[2] + parts[1] + parts[0].slice(-2) + '-';
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('ORDER_NUMBER_COUNTER');
  let counter = null;
  if (saved) {
    try { counter = JSON.parse(saved); } catch (error) {
      throw new Error('Pengaturan urutan nomor pesanan tidak valid.');
    }
    if (!counter || !/^\d{4}-\d{2}-\d{2}$/.test(counter.date) ||
      !Number.isSafeInteger(counter.sequence) || counter.sequence < 0 ||
      counter.sequence > 9999) {
      throw new Error('Pengaturan urutan nomor pesanan tidak valid.');
    }
  }
  let sequence = counter && counter.date === date ? counter.sequence : 0;
  // Data Orders menjadi pembanding bila counter belum ada atau berasal dari backup.
  orders.forEach(function (order) {
    const id = String(order.id || '');
    if (id.startsWith(prefix) && /^\d{4}$/.test(id.slice(prefix.length))) {
      sequence = Math.max(sequence, Number(id.slice(prefix.length)));
    }
  });
  if (sequence >= 9999) {
    throw new Error('Batas 9999 nomor pesanan hari ini sudah tercapai.');
  }
  sequence += 1;
  props.setProperty('ORDER_NUMBER_COUNTER', JSON.stringify({ date: date, sequence: sequence }));
  return prefix + String(sequence).padStart(4, '0');
}

// Request ID, pemilik akun dan hash payload mencegah duplikasi retry.
function createOrder_(data, user) {
  if (!user || user.role !== 'Konsumen') { throw new Error('Checkout menggunakan akun Konsumen.'); }
  recoverOrders_();
  const config = settings_();
  const requestId = text_(data.requestId, 'ID permintaan', 100);
  const payload = {
    type: data.type,
    receipt: data.receipt,
    date: data.date,
    time: data.time,
    name: text_(data.name, 'Nama', 100),
    phone: text_(data.phone, 'Nomor HP', 20),
    areaId: data.areaId || '',
    address: text_(data.address || '', 'Alamat', 1000, true),
    paymentMethod: data.paymentMethod,
    voucherCode: data.voucherCode || '',
    items: data.items
  };
  // Properti opsional menjaga hash retry pesanan lama tetap sama.
  if (data.shippingRateId) {
    payload.shippingRateId = text_(data.shippingRateId, 'Pilihan pengiriman', 100);
  }
  payload.customerId = user.id;
  if (!/^0[0-9]{8,14}$/.test(payload.phone)) {
    throw new Error('Nomor HP diawali 0 dan terdiri dari 9-15 angka.');
  }
  if (data.acceptPolicy !== true) {
    throw new Error('Persetujuan kebijakan diperlukan.');
  }
  const requestHash = digest_(JSON.stringify(payload));
  const orders = rows_('Orders');
  const prior = orders.find(function (row) {
    return row.requestId === requestId;
  });
  if (prior) {
    if (
      !equal_(prior.requestHash, requestHash) ||
      prior.customerId !== user.id
    ) {
      throw new Error('ID permintaan sudah digunakan untuk data berbeda.');
    }
    saveCustomerDelivery_(user, prior);
    return customerOrder_(prior);
  }
  if (config.ordersEnabled !== 'true') {
    throw new Error('Toko belum membuka pemesanan.');
  }
  if (payload.receipt === 'DELIVERY') {
    const area = rows_('ServiceAreas').find(function (row) {
      return row.id === payload.areaId && active_(row.active);
    });
    if (!area || !payload.address) {
      throw new Error('Pilih wilayah aktif dan isi alamat lengkap.');
    }
  }
  const pickupCash = payload.type === 'DIRECT' && payload.receipt === 'PICKUP';
  if (
    ['TRANSFER', 'QRIS', 'PICKUP_CASH'].indexOf(payload.paymentMethod) < 0 ||
    (payload.paymentMethod === 'PICKUP_CASH' && !pickupCash)
  ) {
    throw new Error('Bayar saat ambil hanya untuk pesanan langsung ambil sendiri.');
  }
  const priced = quote_(payload);
  const stamp = now_();
  const order = append_('Orders', Object.assign({}, payload, priced, {
    id: nextOrderId_(stamp, orders),
    requestId: requestId,
    requestHash: requestHash,
    createdAt: stamp,
    paymentDeadline: payload.type === 'PREORDER'
      ? new Date(clock_().date + 'T18:00:00+08:00').toISOString()
      : (typeof deadlineR04_==='function' && databaseLayout_().r04 ? deadlineR04_(payload) : ''),
    paymentStatus: 'UNPAID',
    fulfillment: 'NEW',
    transactionState: 'PREPARING',
    snapshotJson: JSON.stringify({
      items: priced.items,
      shipping: priced.shipping || null
    })
  }));
  SpreadsheetApp.flush();
  const complete = finishOrder_(order);
  audit_(null, 'CREATE_ORDER', complete.id, 'Pesanan dan reservasi tersimpan.');
  saveCustomerDelivery_(user, complete);
  return customerOrder_(complete);
}

// ID akun berasal dari sesi terverifikasi; nomor HP tidak membuktikan kepemilikan.
function accountOrderAccess_(user, data) {
  if (!user || user.role !== 'Konsumen') { throw new Error('Login sebagai Konsumen.'); }
  const order = rows_('Orders').find(function (row) {
    return row.id === data.orderId && row.customerId === user.id;
  });
  if (!order) { throw new Error('Pesanan tidak ditemukan pada akun Anda.'); }
  if (order.transactionState !== 'COMMITTED') {
    throw new Error('Pesanan menunggu rekonsiliasi. Jangan membuat pesanan baru.');
  }
  return order;
}

// Ringkasan riwayat dipaginasi tanpa mengirim snapshot/kunci atau data akun lain.
function myOrders_(user, data) {
  if (!user || user.role !== 'Konsumen') { throw new Error('Login sebagai Konsumen.'); }
  const page = integer_(data.page === undefined ? 0 : data.page, 'Halaman', 0, 1000000);
  const orders = rows_('Orders').filter(function (row) {
    return row.customerId === user.id && row.transactionState === 'COMMITTED';
  }).sort(function (a, b) {
    return String(b.createdAt).localeCompare(String(a.createdAt)) || String(b.id).localeCompare(String(a.id));
  });
  const pageCount = Math.max(1, Math.ceil(orders.length / 10));
  const current = Math.min(page, pageCount - 1);
  return { page: current, pageCount: pageCount, total: orders.length,
    orders: orders.slice(current * 10, current * 10 + 10).map(function (order) {
      return publicRecord_(order, ['id', 'createdAt', 'total', 'paymentStatus', 'fulfillment', 'receipt']);
    }) };
}

function customerOrder_(order) {
  const result = publicRecord_(order, [
    'id', 'createdAt', 'type', 'receipt', 'date', 'time',
    'name', 'phone', 'address', 'paymentMethod', 'subtotal',
    'voucherDiscount', 'total', 'paymentDeadline', 'paymentStatus',
    'fulfillment', 'preparedAt'
  ]);
  Object.assign(result, orderAmounts_(order));
  if (order.receipt === 'DELIVERY') {
    const delivery = rows_('Shipping').find(row => row.orderId === order.id);
    if (delivery) Object.assign(result, publicRecord_(delivery, ['courier','tracking']));
  }
  result.accountOwned = !!order.customerId;
  result.items = JSON.parse(order.snapshotJson).items.map(function (item) {
    return publicRecord_(item, ['name', 'quantity', 'unitPrice']);
  });
  // Hanya status keberadaan tanda terima; ID berkas privat tidak dibagikan.
  result.handoverUploaded = rows_('Files').some(function (file) {
    return file.orderId === order.id && file.kind === 'TANDATERIMA';
  });
  const testimonial = rows_('Testimonials').find(function (row) {
    return row.orderId === order.id && row.customerId === order.customerId;
  });
  result.testimonial = testimonial ? {
    rating: Number(testimonial.rating),
    aspects: JSON.parse(testimonial.aspectsJson || '[]'),
    comment: String(testimonial.comment || ''),
    createdAt: testimonial.createdAt
  } : null;
  return result;
}

// Tagihan lama tetap sama; hanya pesanan baru dengan snapshot ongkir memakai total gabungan.
function orderAmounts_(order) {
  const shipping = JSON.parse(order.snapshotJson).shipping;
  const included = !!shipping && shipping.included === true;
  const fee = included ? Number(shipping.fee) : 0;
  return {
    productTotal: Number(order.total) - fee, shippingFee: fee,
    shippingProvider: included ? shipping.provider : '',
    shippingIncluded: included
  };
}

// Pembayaran diverifikasi dari mutasi masuk dan referensi unik, bukan foto.
function verifyPayment_(user, data) {
  const order = rows_('Orders').find(function (row) { return row.id === data.orderId; });
  if (!order || ['CANCELLED','EXPIRED'].includes(order.fulfillment) || order.transactionState !== 'COMMITTED') {
    throw new Error('Pesanan tidak dapat menerima pembayaran.');
  }
  const reference = text_(data.reference, 'Referensi transaksi', 150);
  const amount = integer_(data.amount, 'Pembayaran', 1, 1000000000);
  if (amount !== Number(order.total)) {
    throw new Error('Nominal pembayaran harus sama dengan total tagihan pesanan.');
  }
  const existing = rows_('Payments').find(function (row) {
    return row.orderId === order.id;
  });
  if (existing) {
    if (existing.reference !== reference || Number(existing.amount) !== amount) {
      throw new Error('Pembayaran sudah tercatat dengan referensi lain.');
    }
  } else {
    if (rows_('Payments').some(function (row) { return row.reference === reference; })) {
      throw new Error('Referensi pembayaran sudah digunakan.');
    }
    append_('Payments', {
      id: recordId_('Payments'),
      requestId: reference,
      orderId: order.id,
      amount: amount,
      reference: reference,
      verifiedAt: now_(),
      verifiedBy: user.id
    });
    SpreadsheetApp.flush();
  }
  patch_('Orders', order, { paymentStatus: 'PAID' });
  audit_(user, 'VERIFY_PAYMENT', order.id, reference);
  return true;
}

function paidAmount_(orderId) {
  return rows_('Payments').filter(function (row) {
    return row.orderId === orderId;
  }).reduce(function (sum, row) { return sum + Number(row.amount); }, 0);
}

function fulfillment_(user, data) {
  const order = rows_('Orders').find(function (row) { return row.id === data.orderId; });
  const transitions = {
    NEW: ['CONFIRMED'],
    CONFIRMED: ['PREPARING'],
    PREPARING: ['READY'],
    READY: ['DISPATCHED', 'COMPLETED'],
    DISPATCHED: ['COMPLETED']
  };
  if (!order || !(transitions[order.fulfillment] || []).includes(data.status)) {
    throw new Error('Perubahan tahap tidak valid.');
  }
  const paid = paidAmount_(order.id) === Number(order.total);
  const cashPickup = order.type === 'DIRECT' && order.receipt === 'PICKUP' && order.paymentMethod === 'PICKUP_CASH';
  if (data.status === 'PREPARING' && !paid && !cashPickup) {
    throw new Error('Pembayaran produk belum terverifikasi.');
  }
  if (
    (data.status === 'DISPATCHED' && (order.receipt !== 'DELIVERY' || !paid)) ||
    (data.status === 'COMPLETED' && !paid)
  ) {
    throw new Error('Produk harus lunas dan tahap penerimaan harus sesuai.');
  }
  if (data.status === 'COMPLETED' && !rows_('Files').some(function (row) {
    return row.orderId === order.id && row.kind === 'TANDATERIMA';
  })) {
    throw new Error('Minta konsumen mengunggah foto tanda terima melalui Status Pesanan sebelum memilih Selesai.');
  }
  if (data.status === 'COMPLETED' &&
    order.receipt === 'DELIVERY' && order.fulfillment !== 'DISPATCHED') {
    throw new Error('Pesanan antar harus dikirim sebelum diselesaikan.');
  }
  patch_('Orders', order, {
    fulfillment: data.status,
    preparedAt: data.status === 'PREPARING' ? now_() : order.preparedAt
  });
  if (databaseLayout_().r04)
    syncLedgerR04_([Object.assign({},order,{fulfillment:data.status})]);
  audit_(user, 'FULFILLMENT', order.id, data.status);
  return true;
}

// Testimoni: satu kali per pesanan, hanya pemilik akun setelah tanda terima berhasil.
function saveTestimonial_(user, data) {
  const order = accountOrderAccess_(user, data);
  if (!rows_('Files').some(function (file) {
    return file.orderId === order.id && file.kind === 'TANDATERIMA';
  })) { throw new Error('Unggah tanda terima sebelum memberikan testimoni.'); }
  if (rows_('Testimonials').some(function (row) { return row.orderId === order.id; })) {
    throw new Error('Testimoni untuk pesanan ini sudah dikirim dan tidak dapat diubah.');
  }
  const rating = Number(data.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error('Pilih rating 1 sampai 5 bintang.');
  }
  const allowed = rating <= 3
    ? ['Kesegaran', 'Rasa', 'Kemasan', 'Porsi', 'Kualitas', 'Kebersihan', 'Ketepatan Waktu', 'Pelayanan']
    : rating === 4 ? ['Ketepatan Waktu', 'Pelayanan'] : [];
  const aspects = data.aspects;
  if (!Array.isArray(aspects) || aspects.length > allowed.length ||
      new Set(aspects).size !== aspects.length ||
      aspects.some(function (value) { return allowed.indexOf(value) < 0; })) {
    throw new Error('Pilihan aspek testimoni tidak valid.');
  }
  const comment = String(data.comment || '').trim();
  if (comment.length > 1000) { throw new Error('Masukan maksimal 1000 karakter.'); }
  const record = {
    id: recordId_('Testimonials'), orderId: order.id, customerId: user.id,
    rating: rating, aspectsJson: JSON.stringify(aspects), comment: comment,
    createdAt: new Date().toISOString()
  };
  append_('Testimonials', record);
  return { rating: rating, aspects: aspects, comment: comment, createdAt: record.createdAt };
}

// Status berasal dari Orders. Perubahan label tidak mengubah kuantitas.
function labelStokR05_(stage) {
  const labels={NEW:'Pesanan Baru',CONFIRMED:'Dikonfirmasi',PREPARING:'Sedang Disiapkan',
    READY:'Siap Diterima',DISPATCHED:'Sedang Dikirim',COMPLETED:'Selesai',
    EXPIRED:'Batal Otomatis',CANCELLED:'Dibatalkan'};
  if (!Object.prototype.hasOwnProperty.call(labels,stage)) throw new Error('Tahap pesanan tidak dikenal: '+stage);
  return labels[stage];
}

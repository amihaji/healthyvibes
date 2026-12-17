// Lapisan tampilan R05.3. Semua aksi bisnis tetap ditangani client.js.
(() => {
 'use strict';
 const q=(s,r=document)=>r.querySelector(s), all=(s,r=document)=>Array.from(r.querySelectorAll(s));
 const logo='<span class="n-logo"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#8aa946" d="M20 43Q-1 39 3 11Q26 21 20 43M20 20Q10 10 21 1Q31 11 24 18Z"/><path fill="#196347" d="M24 43Q19 17 45 7Q50 38 24 43"/><path stroke="#fffef8" fill="none" stroke-width="2" d="M22 46Q28 30 40 16M20 45L8 20"/></svg>Healthy<i>Vibes</i></span>';
 q('.brand').insertAdjacentHTML('beforeend',logo);
 const nav=q('.hv-bottom-nav'), icon=HV_UI.icon;
 q('#site-nav').insertAdjacentHTML('beforeend','<button class="nav-button n-login" data-nav="admin" type="button">Masuk</button>');
 q('#nav-toggle').insertAdjacentHTML('beforebegin','<button class="n-basket" type="button" data-go="cart" aria-label="Keranjang">'+icon('cart')+'</button>');
 const btn=(attr,name,label,active=false)=>'<button type="button" '+attr+(active?' aria-current="page"':'')+'>'+buttonLabel(name,label)+'</button>';
 function header(){
   const admin=!!q('#admin-body'), shop=!!q('.shop-layout');
   document.body.classList.toggle('n-admin',admin);
   const cart=q('.n-basket');
   cart.hidden=!shop;
   const count=Object.values(state.cart).reduce((a,b)=>a+Number(b),0);
   const badge=count?'<b class="n-count">'+count+'</b>':'';
   cart.innerHTML=icon('cart')+badge;
   const shortcuts={Dashboard:'Beranda',Pesanan:'Pesanan',Laporan:'Laporan',Pengaturan:'Pengaturan'};
   nav.innerHTML=admin?Object.keys(shortcuts).filter(k=>adminMenu().includes(k)).map(k=>btn('data-admin-page="'+k+'"',k==='Dashboard'?'home':adminIcons[k],shortcuts[k],state.adminPage===k)).join('')+btn('data-go="menu"','menu','Menu'):
    btn('data-nav="shop"','home','Beranda',shop)+btn('data-go="category"','dashboard','Kategori')+
    btn('data-go="cart"','cart','Keranjang').replace('</button>',badge+'</button>')+
    btn('data-nav="status"','orders','Pesanan',state.page==='status')+btn('data-nav="admin"','users','Akun',!!q('.login-shell'));
 }
 function shop(){
   const hero=q('.shop-hero');
   if(!hero||hero.dataset.ready)return;
   hero.dataset.ready='1';
   const pdf=q('.hero-action');
   // Pertahankan tautan asli, termasuk target PDF dan perlindungan tab baru.
   hero.innerHTML='<div class="hero-copy"><span>Healthy Vibes Pilihan Sehat</span><h1 id="shop-title">Dibuat dengan sepenuh hati, <br>dinikmati setiap hari</h1><p>Pesan langsung atau rencanakan cemilan Anda untuk besok</p></div>';
   pdf.textContent='Lihat Katalog';
   pdf.setAttribute('aria-label','Lihat Katalog (PDF, tab baru)');
   q('.hero-copy',hero).append(pdf);
   const filter=q('.catalog-filters'), pills=q('.hv-category-pills');
   const tools=document.createElement('div');
   tools.className='n-display';
   tools.append(q('.availability-option'),q('.hv-view-switch'));
   hero.after(tools);
   q('#product-search').placeholder='Cari produk...';
   filter.insertAdjacentHTML('afterbegin','<svg class="ui-icon" viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>');
   const vouchers=q('.voucher-offers'), type=q('.order-type'), note=type.nextElementSibling;
   const bar=document.createElement('div');bar.className='n-row';
   bar.append(type);
   pills.after(bar);
   const schedule=document.createElement('div');
   const offers=document.createElement('div');
   bar.after(schedule,offers);
   function disclosure(label,id,box,content,open){
     const button=document.createElement('button');
     button.type='button';button.textContent=label;
     button.className='n-expand';box.id=id;
     button.setAttribute('aria-controls',id);
     const toggle=on=>{box.hidden=!on;button.setAttribute('aria-expanded',String(on))};
     toggle(open);button.onclick=()=>toggle(box.hidden);
     box.append(content);bar.append(button);
   }
   const closed=state.catalog.settings.ordersEnabled!=='true'&&!state.catalogLoading&&!state.catalogError;
   if(closed){
     const alert=document.createElement('p');alert.className='alert alert-warning small';
     alert.textContent='Toko belum membuka pemesanan.';bar.before(alert);
     note.textContent=note.textContent.replace(alert.textContent,'');
   }
   disclosure('Jadwal Preorder','n-schedule',schedule,note,state.type==='PREORDER');
   if(!vouchers){
     offers.className='small text-secondary py-2';
     offers.textContent=state.catalogLoading?'Memuat voucher...':state.catalogError?'Voucher belum dapat dimuat.':'Belum ada voucher yang berlaku.';
   }
   disclosure('Voucher','n-offers',offers,vouchers||'',false);
   q('.cart-panel').querySelector('#checkout-button').id='n-checkout';
 }
 function decorateProducts(){
   all('.product-card:not([data-natural])').forEach(card=>{
     card.dataset.natural='1';
     const h=q('h2',card), price=q('.price',card);
     if(!h||!price)return;
     const b=document.createElement('button');b.type='button';b.className='n-detail';b.textContent=h.textContent;h.replaceChildren(b);
     const wrap=document.createElement('div');wrap.className='n-description';
     while(h.nextElementSibling&&h.nextElementSibling!==price)wrap.append(h.nextElementSibling);
     price.before(wrap);
     const frame=q('.hv-photo-frame',card);frame.style.cursor='pointer';
   });
 }
 function photos(root){
   all('.cart-quantity',root).forEach(row=>{
     const line=row.closest('.border-bottom');
     if(!line||line.dataset.natural)return;
     line.dataset.natural='1';
     const p=state.catalog?.products.find(p=>p.id===q('[data-add]',row).dataset.add);
     if(p?.photoFileId)thumb(line,p);
   });
 }
 function thumb(line,p){
   const el=document.createElement('div');el.className='n-thumb';
   el.dataset.photo=p.id;el.dataset.photoFile=p.photoFileId;line.prepend(el);loadProductPhoto(el);
 }
 function dashboard(){
   const k=q('#admin-body .kpis');
   if(!k||k.dataset.ready)return;
   k.dataset.ready='1';
   const labels={Pesanan:'Pesanan',Products:'Produk',Users:'Pengguna',Laporan:'Laporan',Pengaturan:'Pengaturan',PreorderCapacity:'Preorder',ReadyStock:'Stok'};
   const entries=Object.keys(labels).filter(x=>adminMenu().includes(x)).slice(0,6);
   k.insertAdjacentHTML('beforebegin','<section class="n-welcome"><h2>Selamat Datang,<br>'+safe(state.user.name)+'</h2><p>Kelola toko dengan mudah dan efisien</p></section><div class="n-grid">'+entries.map(x=>btn('data-admin-page="'+x+'"',adminIcons[x],labels[x])).join('')+'</div>');
 }
 function records(){
   all('#admin-body table:has(#master-rows),#order-list table').forEach(table=>{
     const labels=all('thead th',table).map(h=>h.textContent);
     table.classList.add('n-records');
     all('tbody tr:not([data-natural])',table).forEach((row,i)=>{
       row.dataset.natural='1';
       [...row.cells].forEach((c,j)=>c.dataset.title=labels[j]||'');
       if(table.classList.contains('users-table')){
         const b=document.createElement('button');b.type='button';b.className='n-more';b.textContent='Hak akses';b.setAttribute('aria-expanded','false');row.cells[0].append(b);
       }
       if(state.adminPage==='Products'){
         const id=q('[data-edit]',row)?.dataset.edit;
         const p=state.admin.tables.Products.find(x=>x.id===id);
         if(p?.photoFileId)thumb(row.cells[0],p);
       }
     });
   });
 }
 function refresh(){
   if(app.firstElementChild!==refresh.last){
     if(q('#checkout-form,.login-card'))window.scrollTo({top:0,behavior:"instant"});
     refresh.last=app.firstElementChild;header();shop();
     const login=q('.login-card');
     if(login){login.insertAdjacentHTML('afterbegin',logo);q('#login-title').textContent='Masuk ke Akun';q('[for="login-pass"]').textContent='Password'}
   }
   decorateProducts();dashboard();records();photos(app);photos(dialog);
 }
 let pending=false;
 new MutationObserver(()=>{if(!pending){pending=true;queueMicrotask(()=>{refresh();pending=false})}}).observe(document.body,{childList:true,subtree:true});
 document.addEventListener('click',async e=>{
   const target=e.target.closest('button,.hv-photo-frame');if(!target)return;
   if(target.matches('.n-more'))target.setAttribute('aria-expanded',target.closest('tr').classList.toggle('expanded'));
   if(target.matches('.n-detail,.hv-photo-frame')&&target.closest('.product-card')){
     const card=target.closest('article');
     showEditor(q('h2',card).textContent,'<div class="n-product">'+q('.hv-photo-frame',card).outerHTML+q('.n-description',card).innerHTML+q('.price',card).outerHTML+'</div>');
     const photo=q('.n-product [data-photo]',dialog);if(photo&&!q('img',photo))loadProductPhoto(photo);
   }
   if(target.closest('.n-product')&&target.dataset.add)dialog.close();
   if(target.id==='n-checkout')startCheckout().catch(err=>notify(err.message,true));
   if(target.dataset.go==='menu'){const d=q('#admin-navigation');d.open=true;requestAnimationFrame(()=>d.scrollIntoView({block:'center'}));return}
   if(target.dataset.go){
     try{
       if(!q('.shop-layout'))await navigate('shop');
       if(!q('.shop-layout'))return;
       if(target.dataset.go==='cart')q('#mobile-cart-button').click();
       else q('.hv-category-pills').scrollIntoView({block:'start'});
     }catch(err){notify(err.message,true)}
   }
   if(target.dataset.nav||target.dataset.adminPage)window.scrollTo({top:0,behavior:"instant"});
 });
 refresh();
})();

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
function fixture() {
  let opens = 0, id = 'main';
  const ctx = vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=>id})},SpreadsheetApp:{openById:id=>({id, sequence:++opens})}});
  vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'../apps-script/Store.gs'),'utf8'),ctx);
  return {ctx, opens:()=>opens, setId:v=>{id=v;}};
}
test('handle database digunakan ulang hanya dalam satu scope',()=>{
  const f=fixture();
  assert.equal(f.ctx.withDatabaseScope_(()=>f.ctx.database_()===f.ctx.database_()),true);
  assert.equal(f.opens(),1);
  f.ctx.withDatabaseScope_(()=>f.ctx.database_());
  assert.equal(f.opens(),2);
});
test('scope dibersihkan saat operasi gagal',()=>{
  const f=fixture();
  assert.throws(()=>f.ctx.withDatabaseScope_(()=>{f.ctx.database_();throw Error('test');}));
  f.ctx.database_(); f.ctx.database_(); assert.equal(f.opens(),3);
});
test('handle tidak tertukar ketika ID berbeda',()=>{
  const f=fixture();
  f.ctx.withDatabaseScope_(()=>{assert.equal(f.ctx.database_().id,'main');f.setId('other');assert.equal(f.ctx.database_().id,'other');f.setId('main');assert.equal(f.ctx.database_().sequence,1);});
  assert.equal(f.opens(),2);
});

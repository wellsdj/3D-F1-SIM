const {test}=require('node:test'), assert=require('node:assert/strict');
test('settings keep their types, persist, and reset',()=>{
  const store={}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v);}};
  delete require.cache[require.resolve('../game-settings.js')];
  const S=require('../game-settings.js');
  S.set('tc',2); S.set('tc','high'); S.set('nope',1);
  assert.equal(S.get('tc'),2);
  assert.equal(JSON.parse(store[S.KEY]).tc,2);
  S.reset(); assert.equal(S.get('tc'),S.DEFAULTS.tc);
  delete global.localStorage;
});

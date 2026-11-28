const {test}=require('node:test'), assert=require('node:assert/strict');
test('settings keep their types, persist, and reset',()=>{
  const store={}; global.localStorage={getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v);}};
  delete require.cache[require.resolve('../game-settings.js')];
  const S=require('../game-settings.js');
  S.set('steerSpeed',1.5); S.set('steerSpeed','fast'); S.set('nope',1);
  assert.equal(S.get('steerSpeed'),1.5);
  assert.equal(JSON.parse(store[S.KEY]).steerSpeed,1.5);
  S.reset(); assert.equal(S.get('steerSpeed'),S.DEFAULTS.steerSpeed);
  delete global.localStorage;
});

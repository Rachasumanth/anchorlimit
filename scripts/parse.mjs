import fs from 'fs'; import bs58 from 'bs58';
const s=JSON.parse(fs.readFileSync('deposit-sample.json')); const b=Buffer.from(s.deposit.transaction,'base64');
let o=0; const sv=()=>{let v=0,sh=0;for(;;){const x=b[o++];v|=(x&0x7f)<<sh;if(!(x&0x80))break;sh+=7}return v};
const ns=sv(); const sigs=[]; for(let i=0;i<ns;i++){sigs.push(b.subarray(o,o+64).every(x=>x===0)?'zero':'present');o+=64}
console.log('numSigs',ns,sigs);
let ver='legacy'; if(b[o]&0x80){ver=b[o]&0x7f;o++}
const h=[b[o],b[o+1],b[o+2]];o+=3; console.log('ver',ver,'header',h);
const na=sv(); const keys=[]; for(let i=0;i<na;i++){keys.push(bs58.encode(b.subarray(o,o+32)));o+=32}
o+=32; const ni=sv(); console.log('keys',keys.map((k,i)=>i+':'+k).join('\n'));
for(let i=0;i<ni;i++){const p=b[o++];const nac=sv();const ac=[...b.subarray(o,o+nac)];o+=nac;const dl=sv();const d=b.subarray(o,o+dl);o+=dl;console.log('ix',keys[p],'accts',ac,'data',d.toString('hex'))}
if(ver===0){const nl=sv();console.log('lookups',nl)}
console.log('user',s.owner,'vault',s.vault.vaultPubkey)

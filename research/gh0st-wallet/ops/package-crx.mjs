import {createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const {version} = JSON.parse(await readFile(new URL('extension/public/manifest.json', root)));
const release = new URL('releases/'+version+'/', root);
const basename = 'gh0st-wallet-chrome-robinhood-'+version;
const keyDirectory = new URL('private/crx-signing/', root);
await mkdir(keyDirectory, {recursive:true, mode:0o700});
const keyFile = new URL('extension.pem', keyDirectory);
try {
  await readFile(keyFile);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength:3072});
  await writeFile(keyFile, privateKey.export({format:'pem',type:'pkcs8'}), {flag:'wx',mode:0o600});
}
const key = createPrivateKey(await readFile(keyFile));
const publicKey = createPublicKey(key).export({format:'der',type:'spki'});
const zip = await readFile(new URL(basename+'.zip',release));
function varint(value) {
  const bytes=[];
  while (value>127) {bytes.push((value & 127)|128); value=Math.floor(value/128);}
  return Buffer.from([...bytes,value]);
}
function field(tag, bytes) {
  return Buffer.concat([varint(tag*8+2),varint(bytes.length),bytes]);
}
function uint32(value) {
  const result=Buffer.alloc(4);
  result.writeUInt32LE(value);
  return result;
}
const extensionId=createHash('sha256').update(publicKey).digest().subarray(0,16);
const metadata=field(1,extensionId);
const signed=Buffer.concat([Buffer.from('CRX3 SignedData\0'),uint32(metadata.length),metadata,zip]);
const signature=sign('sha256',signed,key);
if (!verify('sha256',signed,createPublicKey(key),signature)) throw new Error('Signature verification failed');
const proof=Buffer.concat([field(1,publicKey),field(2,signature)]);
const header=Buffer.concat([field(2,proof),field(10000,metadata)]);
await writeFile(new URL(basename+'.crx',release),Buffer.concat([Buffer.from('Cr24'),uint32(3),uint32(header.length),header,zip]));
console.log('Chrome extension ID',extensionId.toString('hex').replace(/[0-9a-f]/g,n=>String.fromCharCode(97+parseInt(n,16))));

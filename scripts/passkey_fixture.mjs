// Copyright 2026 James Trefry
// SPDX-License-Identifier: MIT

// Prints the signed answer that src/passkey.rt's tests check. The private key
// is thrown away, so each run prints another, equally good one:
//   node scripts/passkey_fixture.mjs
import {createHash,createHmac,generateKeyPairSync,sign} from "node:crypto";

const hash=data=>createHash("sha256").update(data).digest();
const key=createHmac("sha256",Buffer.alloc(32,7)).update("rattle-web passkeys").digest();
const head=Buffer.alloc(24,9);
head.writeBigUInt64BE(1_800_000_000n+300n);
const challenge=Buffer.concat([head,createHmac("sha256",key).update(head).update("sign-in").digest()]);

const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"P-256"});
const {x,y}=publicKey.export({format:"jwk"});
const client=Buffer.from(JSON.stringify({type:"webauthn.get",challenge:challenge.toString("base64url"),
  origin:"https://example.com",crossOrigin:false}));
// Present, verified, able to sync, and backed up.
const device=Buffer.concat([hash("example.com"),Buffer.from([0x1d,0,0,0,0])]);
const signature=sign("sha256",Buffer.concat([device,hash(client)]),privateKey);

const print=(name,data)=>console.log(`    const ${name}: &str = "${data.toString("base64url")}";`);
print("PUBLIC_KEY",Buffer.concat([x,y].map(half=>Buffer.from(half,"base64url"))));
print("CLIENT",client);
print("DEVICE",device);
print("SIGNATURE",signature);

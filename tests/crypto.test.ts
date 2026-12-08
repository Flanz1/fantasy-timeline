// The GitHub App's JWT from a PKCS#1 key ("BEGIN RSA PRIVATE KEY"), the format GitHub hands out and production uses:
// worker/src/crypto.ts wraps it into PKCS#8 for WebCrypto.

import { describe, expect, it } from "vitest";
import { appJwt, fromB64url, pkcs1ToPkcs8 } from "../worker/src/crypto";

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const enc = new TextEncoder();
const json = (part: string) => JSON.parse(new TextDecoder().decode(fromB64url(part)));
const pem = (label: string, der: Uint8Array) => {
  const b64 = btoa(String.fromCharCode(...der));
  return `-----BEGIN ${label}-----\n${b64.replace(/.{64}/g, "$&\n")}\n-----END ${label}-----\n`;
};

/** One DER element at `at`: its tag and where its contents start and end. */
function tlv(b: Uint8Array, at: number): { tag: number; start: number; end: number } {
  let len = b[at + 1];
  let head = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + b[at + 2 + i];
    head += n;
  }
  return { tag: b[at], start: at + head, end: at + head + len };
}

/** A fresh key pair, its private key both as PKCS#8 (what WebCrypto exports) and as the PKCS#1 key inside it. */
async function keys(bits: number) {
  const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: bits, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  // PrivateKeyInfo ::= SEQUENCE { version INTEGER, algorithm AlgorithmIdentifier, privateKey OCTET STRING (PKCS#1) }
  const version = tlv(pkcs8, tlv(pkcs8, 0).start);
  const octet = tlv(pkcs8, tlv(pkcs8, version.end).end);
  expect(octet.tag).toBe(0x04);
  const pkcs1 = pkcs8.slice(octet.start, octet.end);
  return { pair, pkcs8, pkcs1 };
}

describe("the App's key in PKCS#1", () => {
  for (const bits of [1024, 2048, 4096]) {
    it(`wraps a ${bits}-bit key exactly as PKCS#8 has it`, async () => {
      const { pkcs8, pkcs1 } = await keys(bits);
      expect(pkcs1[0]).toBe(0x30);
      expect(pkcs1ToPkcs8(pkcs1)).toEqual(pkcs8);
    });
  }

  it("writes short DER lengths in one byte", () => {
    expect([...pkcs1ToPkcs8(new Uint8Array([1, 2, 3]))]).toEqual([0x30, 0x17, 0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00, 0x04, 0x03, 1, 2, 3]);
  });

  it("signs a JWT that checks out with the App's public key", async () => {
    const { pair, pkcs1 } = await keys(2048);
    const now = 1_800_000_000;
    const jwt = await appJwt("123", pem("RSA PRIVATE KEY", pkcs1), now);
    const [head, body, sig] = jwt.split(".");
    expect(json(head)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(json(body)).toEqual({ iat: now - 60, exp: now + 540, iss: "123" });
    expect(await crypto.subtle.verify(RSA, pair.publicKey, fromB64url(sig), enc.encode(`${head}.${body}`))).toBe(true);
    // Another key's signature doesn't pass.
    const other = await keys(2048);
    const forged = (await appJwt("123", pem("RSA PRIVATE KEY", other.pkcs1), now)).split(".")[2];
    expect(await crypto.subtle.verify(RSA, pair.publicKey, fromB64url(forged), enc.encode(`${head}.${body}`))).toBe(false);
  });
});

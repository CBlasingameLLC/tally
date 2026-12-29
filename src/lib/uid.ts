// Ids for records that two people's phones need to agree on. Dexie's ++id is
// only unique on one device; these are random enough to never collide and short
// enough to travel inside a link.

const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newUid(length = 14): string {
  let out = "";
  while (out.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // Skip the tail of the byte range so every letter is equally likely.
      if (byte >= 256 - (256 % ALPHABET.length)) continue;
      out += ALPHABET[byte % ALPHABET.length];
      if (out.length === length) break;
    }
  }
  return out;
}

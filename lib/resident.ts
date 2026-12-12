import { type Report } from "./cities";

export type Resident = {
  name: string;
  key: CryptoKey;
  salt: Uint8Array<ArrayBuffer>;
  reports: Report[];
};
type RecordData = {
  salt: Uint8Array<ArrayBuffer>;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
};

function records(name: string, value?: RecordData, create = false) {
  return new Promise<RecordData | undefined>((resolve, reject) => {
    const open = indexedDB.open("blockvoice", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("profiles");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction("profiles", value ? "readwrite" : "readonly");
      const store = tx.objectStore("profiles");
      const request = value
        ? create
          ? store.add(value, name)
          : store.put(value, name)
        : store.get(name);
      tx.oncomplete = () => {
        db.close();
        resolve(value ? undefined : request.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
const bytes = new TextEncoder();
export async function save(user: Resident, reports: Report[], create = false) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    user.key,
    bytes.encode(JSON.stringify(reports)),
  );
  await records(user.name, { salt: user.salt, iv, data }, create);
  return { ...user, reports };
}
export async function unlock(
  username: string,
  password: string,
  create: boolean,
): Promise<Resident> {
  const name = username.trim().toLowerCase();
  if (!name || password.length < 8)
    throw Error("Enter a username and at least eight password characters.");
  const old = await records(name);
  if (create && old) throw Error("That profile exists here. Sign in instead.");
  if (!create && !old)
    throw Error("No profile with that name exists in this browser.");
  const salt = old?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const base = await crypto.subtle.importKey(
    "raw",
    bytes.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const user = { name, key, salt, reports: [] };
  if (!old) return save(user, [], true);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: old.iv },
      key,
      old.data,
    );
    return { ...user, reports: JSON.parse(new TextDecoder().decode(plain)) };
  } catch {
    throw Error("Check your password and try again.");
  }
}

// Export / import des données, avec chiffrement optionnel (AES-GCM 256, clé dérivée par PBKDF2).
import { normalize } from './storage.js';

const FORMAT = 'suivi-cycle-backup';
const ITERATIONS = 310000;

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(bytes) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(str) {
  return Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
}

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Produit le contenu texte d'un fichier de sauvegarde. */
export async function exportBackup(data, password = '') {
  const exportedAt = new Date().toISOString();
  if (!password) {
    return JSON.stringify({ format: FORMAT, encrypted: false, exportedAt, data }, null, 2);
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data))));
  return JSON.stringify({
    format: FORMAT,
    encrypted: true,
    exportedAt,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toBase64(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64(iv) },
    payload: toBase64(cipher),
  }, null, 2);
}

/** Lit l'en-tête d'un fichier de sauvegarde pour savoir s'il faut un mot de passe. */
export function inspectBackup(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Le fichier n\'est pas un JSON valide.');
  }
  if (parsed?.format !== FORMAT) throw new Error('Ce fichier n\'est pas une sauvegarde de l\'application.');
  return parsed;
}

/** Déchiffre (si besoin) et valide une sauvegarde. */
export async function importBackup(parsed, password = '') {
  if (!parsed.encrypted) return normalize(parsed.data);
  if (!password) throw new Error('Mot de passe requis.');
  try {
    const key = await deriveKey(password, fromBase64(parsed.kdf.salt));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(parsed.cipher.iv) },
      key,
      fromBase64(parsed.payload),
    );
    return normalize(JSON.parse(dec.decode(plain)));
  } catch {
    throw new Error('Mot de passe incorrect ou fichier endommagé.');
  }
}

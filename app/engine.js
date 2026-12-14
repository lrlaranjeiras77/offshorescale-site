import { makeWasi } from './wasi.js';

// Carrega o motor de regras (o mesmo código Swift do app iOS, compilado para WebAssembly).
let ex = null;
export async function loadEngine(url = 'engine.wasm?v=0b8c384552') {
  if (ex) return;
  const wasi = makeWasi();
  const resp = await fetch(url);
  const { instance } = WebAssembly.instantiateStreaming
    ? await WebAssembly.instantiateStreaming(resp, wasi.imports)
    : await WebAssembly.instantiate(await resp.arrayBuffer(), wasi.imports);
  wasi.setMemory(instance.exports.memory);
  instance.exports._initialize?.();
  ex = instance.exports;
}

function put(bytes) {
  const p = ex.ow_alloc(bytes.length || 1);
  new Uint8Array(ex.memory.buffer, p, bytes.length).set(bytes);
  return p;
}

/// profileJSON = texto do documento do perfil (igual ao do iCloud); today = 'AAAA-MM-DD'.
export function compute(profileJSON, today, monthsAhead = 14) {
  const enc = new TextEncoder();
  const a = enc.encode(profileJSON), b = enc.encode(today);
  const pa = put(a), pb = put(b);
  try {
    const n = ex.ow_compute(pa, a.length, pb, b.length, monthsAhead);
    const out = new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.ow_output_ptr(), n));
    return JSON.parse(out);
  } finally { ex.ow_free(pa); ex.ow_free(pb); }
}

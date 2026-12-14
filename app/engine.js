import { makeWasi } from './wasi.js';

// Carrega o motor de regras (o mesmo código Swift do app iOS, compilado para WebAssembly).
let ex = null;
export async function loadEngine(url = 'engine.wasm?v=dcf878db91', onStep = () => {}) {
  if (ex) return;
  if (typeof WebAssembly !== 'object') throw new Error('Este navegador está sem WebAssembly (no iPhone, o Modo de Isolamento desliga). Abra no Safari ou no Chrome.');
  const wasi = makeWasi();
  onStep('Baixando o motor de cálculo…');
  const resp = await fetch(url, { cache: 'force-cache' });
  if (!resp.ok) throw new Error('Falha ao baixar o motor de cálculo (HTTP ' + resp.status + ').');
  // Sem instantiateStreaming: em alguns navegadores do iPhone ele trava com arquivos compactados.
  const bytes = await resp.arrayBuffer();
  onStep('Preparando o motor de cálculo…');
  const { instance } = await WebAssembly.instantiate(bytes, wasi.imports);
  wasi.setMemory(instance.exports.memory);
  instance.exports._initialize?.();
  ex = instance.exports;
}

function put(bytes) {
  const p = ex.ow_alloc(bytes.length || 1);
  new Uint8Array(ex.memory.buffer, p, bytes.length).set(bytes);
  return p;
}

function readOut(n) {
  return JSON.parse(new TextDecoder().decode(new Uint8Array(ex.memory.buffer, ex.ow_output_ptr(), n)));
}

/// Calendário de um mês qualquer ('AAAA-MM'), do último cálculo.
export function month(ym) {
  const [y, m] = ym.split('-').map(Number);
  return readOut(ex.ow_month(y, m));
}

/// profileJSON = texto do documento do perfil (igual ao do iCloud); today = 'AAAA-MM-DD'.
export function compute(profileJSON, today) {
  const enc = new TextEncoder();
  const a = enc.encode(profileJSON), b = enc.encode(today);
  const pa = put(a), pb = put(b);
  try {
    const n = ex.ow_compute(pa, a.length, pb, b.length, 0);
    return readOut(n);
  } finally { ex.ow_free(pa); ex.ow_free(pb); }
}

/// Tela de consulta igual à do app: { screen: 'af'|'bh'|'day'|'entries', month, date, segment, today }.
export function screen(req) {
  const b = new TextEncoder().encode(JSON.stringify(req));
  const p = put(b);
  try { return readOut(ex.ow_screen(p, b.length)); } finally { ex.ow_free(p); }
}

// WASI mínimo para o motor do Offshore Scale no navegador: sem arquivos, só relógio, aleatório e console.
export function makeWasi() {
  let memory = null;
  const ENOSYS = 52, EBADF = 8, SUCCESS = 0;
  const view = () => new DataView(memory.buffer);
  const imports = {
    args_sizes_get: (argc, size) => { view().setUint32(argc, 0, true); view().setUint32(size, 0, true); return SUCCESS; },
    args_get: () => SUCCESS,
    environ_sizes_get: (c, s) => { view().setUint32(c, 0, true); view().setUint32(s, 0, true); return SUCCESS; },
    environ_get: () => SUCCESS,
    clock_res_get: (id, out) => { view().setBigUint64(out, 1000n, true); return SUCCESS; },
    clock_time_get: (id, prec, out) => {
      const ns = id === 0 ? BigInt(Date.now()) * 1000000n : BigInt(Math.round(performance.now() * 1e6));
      view().setBigUint64(out, ns, true); return SUCCESS;
    },
    random_get: (ptr, len) => { crypto.getRandomValues(new Uint8Array(memory.buffer, ptr, len)); return SUCCESS; },
    fd_write: (fd, iovs, iovsLen, nwritten) => {
      let total = 0, text = '';
      for (let i = 0; i < iovsLen; i++) {
        const p = view().getUint32(iovs + i * 8, true), l = view().getUint32(iovs + i * 8 + 4, true);
        text += new TextDecoder().decode(new Uint8Array(memory.buffer, p, l)); total += l;
      }
      if (text.trim()) console[fd === 2 ? 'warn' : 'log']('[motor]', text);
      view().setUint32(nwritten, total, true); return SUCCESS;
    },
    fd_prestat_get: () => EBADF,
    fd_close: () => SUCCESS,
    proc_exit: (code) => { throw new Error('motor encerrou: ' + code); },
  };
  const wasi = new Proxy(imports, { get: (t, k) => t[k] ?? (() => ENOSYS) });
  return { imports: { wasi_snapshot_preview1: wasi }, setMemory(m) { memory = m; } };
}

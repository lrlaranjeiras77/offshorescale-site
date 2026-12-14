import { loadEngine, compute, month as monthMarks } from './engine.js?v=ce86ecb78f';
import { CONFIG } from './config.js';
import { setUpCloud, pullChanges, cloudProfiles, cloudConfigured } from './cloud.js';

const $ = (id) => document.getElementById(id);
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const state = { yearMode: false, mode: null, profileJSON: null, profileId: null, data: null, month: null, lastSync: null };

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(section) {
  for (const id of ['welcome', 'loading', 'error', 'app']) $(id).hidden = id !== section;
  if (section === 'loading') armWatchdog(); else clearTimeout(watchdog);
}
let stage = 'início';
function step(text) { stage = text; $('loading').textContent = text; }
// Nunca ficar em "Carregando…" para sempre: depois de 40 s mostra o erro com a etapa em que parou.
let watchdog = null;
function armWatchdog() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { if (!$('loading').hidden) fail('O carregamento demorou demais (etapa: ' + stage + '). Confira a internet e toque em Tentar de novo.'); }, 40000);
}
window.addEventListener('error', (e) => fail('Erro no site: ' + (e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => fail('Erro no site: ' + (e.reason?.message || e.reason)));
function fail(msg) { $('error').innerHTML = `<p>${esc(msg)}</p><button onclick="location.reload()">Tentar de novo</button>`; show('error'); }

// ---------- Cálculo e telas ----------
function recompute() {
  if (!state.profileJSON) return fail('Os dados vieram vazios. Toque em Tentar de novo.');
  let out;
  try { out = compute(state.profileJSON, todayISO()); } catch (e) { return fail('Erro no cálculo: ' + (e.message || e)); }
  if (out.error) return fail(out.error);
  state.data = out;
  if (!state.month) state.month = todayISO().slice(0, 7);
  renderPainel(); renderCalendar(); renderAF(); renderBH();
  show('app');
}

function renderPainel() {
  const p = state.data.painel;
  const [y, m, d] = p.today.split('-').map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  $('tab-painel').innerHTML = `
    <div class="status">
      <div class="status-main">
        <span class="badge" style="background:${esc(p.badgeColor)}">${esc(p.badge)}</span>
        <h2>${esc(p.headline)}</h2>
      </div>
      <div class="today"><b>${d}</b><span>${MONTHS[m - 1]}</span><small>${wd}</small></div>
      <div class="next">
        ${p.nextBoarding ? `<div><small>Próximo embarque</small><b>${esc(p.nextBoarding)}</b></div>` : ''}
        ${p.nextDisembark ? `<div><small>Próximo desembarque</small><b>${esc(p.nextDisembark)}</b></div>` : ''}
      </div>
      ${p.big ? `<p class="big">${esc(p.big)}</p>` : ''}
      ${p.small ? `<p class="small">${esc(p.small)}</p>` : ''}
    </div>
    <div class="cards">
      ${p.cards.map((c) => `<div class="card${c.negative ? ' neg' : ''}"><small>${esc(c.title)}</small><b>${esc(c.value)}</b></div>`).join('')}
    </div>
    ${(p.alerts.length || p.pendings || p.conflicts) ? `
    <div class="alerts"><h3>Alertas</h3>
      ${p.alerts.map((a) => `<p>🔔 ${esc(a)}</p>`).join('')}
      ${p.conflicts ? `<p>⑂ ${p.conflicts === 1 ? '1 conflito de escala para decidir' : p.conflicts + ' conflitos de escala para decidir'}</p>` : ''}
      <p>⚠️ ${p.pendings} pendência(s) para conferir</p>
    </div>` : ''}`;
}

const LEGEND = [
  ['#FF9933', 'Embarque'], ['#B8E8B3', 'Folga'], ['#B3D9FF', 'Adm/sede'], ['#FFFFFF', 'Férias/neutro'],
  ['#FFB8B8', 'Atestado'], ['#EBD69E', 'Treinamento'], ['#B3E3E0', 'Viagem'], ['#DBC2ED', 'Ausência'], ['#FFC2E3', 'A definir'],
];

function shiftMonth(ym, delta) {
  let [y, m] = ym.split('-').map(Number);
  m += delta; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
}

// Como no app: Mês/Ano, e o mês volta e avança sem limite (dias fora do cálculo ficam sem cor).
function renderCalendar() {
  const el = $('tab-calendario');
  const [y, m] = state.month.split('-').map(Number);
  const toggle = `<div class="seg"><button data-y="0" class="${state.yearMode ? '' : 'on'}">Mês</button><button data-y="1" class="${state.yearMode ? 'on' : ''}">Ano</button></div>`;
  if (state.yearMode) {
    el.innerHTML = toggle + `<div class="year">${Array.from({ length: 12 }, (_, i) => {
      const ym = `${y}-${String(i + 1).padStart(2, '0')}`;
      const mm = monthMarks(ym);
      const blanks = new Date(y, i, 1).getDay();
      return `<button class="mini" data-ym="${ym}"><b>${String(i + 1).padStart(2, '0')}/${y}</b><span class="mgrid">${'<i></i>'.repeat(blanks)}${mm.days.map((d) => `<i class="c" style="background:${esc(d.color || 'transparent')}"></i>`).join('')}</span></button>`;
    }).join('')}</div>`;
  } else {
    const cur = monthMarks(state.month);
    const blanks = new Date(y, m - 1, 1).getDay();
    const today = todayISO();
    const cells = cur.days.map((d) => {
      const n = Number(d.date.slice(8));
      return `<button class="day${d.bordered ? ' bordered' : ''}${d.date === today ? ' is-today' : ''}" style="background:${esc(d.color || 'transparent')}" data-date="${d.date}"
        title="${esc(d.status)}${d.holiday ? ' · feriado' : ''}">
        ${d.personal ? '<i class="mk star">★</i>' : ''}${d.offSchedule ? '<i class="mk plus">+</i>' : ''}
        <span class="num${d.holiday ? ' hol' : ''}">${n}</span>
        <span class="arrow">${d.disembark ? '⤓' : ''}${d.embark ? '⤒' : ''}</span>
        ${d.overtime ? '<i class="mk he"></i>' : ''}${d.ticket ? '<i class="mk plane">✈</i>' : ''}${d.lodging ? '<i class="mk bed">🛏</i>' : ''}
      </button>`;
    }).join('');
    el.innerHTML = toggle + `
      <div class="month-head">
        <button id="prev-month" aria-label="Mês anterior">‹</button>
        <h2>${MONTHS[m - 1][0].toUpperCase() + MONTHS[m - 1].slice(1)} de ${y}</h2>
        <button id="next-month" aria-label="Próximo mês">›</button>
      </div>
      <div class="grid">
        ${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((w) => `<span class="wd">${w}</span>`).join('')}
        ${'<span></span>'.repeat(blanks)}${cells}
      </div>
      <p id="day-info" class="day-info"></p>
      <div class="legend">
        ${LEGEND.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}
        <span><b>⤒</b>Embarque</span><span><b>⤓</b>Desembarque</span><span><b class="plus">+</b>Extra/prorrog./permuta</span>
        <span><i class="dot"></i>HE</span><span><b class="star">★</b>Pessoal</span><span><b class="star">✈</b>Passagem</span>
        <span><b>🛏</b>Hospedagem</span><span><b class="hol">12</b>Feriado</span>
      </div>`;
    $('prev-month').onclick = () => { state.month = shiftMonth(state.month, -1); renderCalendar(); };
    $('next-month').onclick = () => { state.month = shiftMonth(state.month, 1); renderCalendar(); };
    for (const b of el.querySelectorAll('.day')) {
      b.onclick = () => {
        const d = cur.days.find((x) => x.date === b.dataset.date);
        const br = d.date.split('-').reverse().join('/');
        $('day-info').textContent = `${br}: ${d.status || 'fora do período calculado'}${d.holiday ? ' · feriado' : ''}${d.overtime ? ' · com HE' : ''}`;
      };
    }
  }
  for (const b of el.querySelectorAll('.seg button')) b.onclick = () => { state.yearMode = b.dataset.y === '1'; renderCalendar(); };
  for (const b of el.querySelectorAll('.mini')) b.onclick = () => { state.month = b.dataset.ym; state.yearMode = false; renderCalendar(); };
}

function ledger(rows, cols, emptyText) {
  if (!rows.length) return `<p class="note">${emptyText}</p>`;
  return `<table class="ledger"><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr class="${r._cls || ''}">${cols.map((c) => `<td>${esc(c[1](r))}</td>`).join('')}</tr>`).join('')}
  </tbody></table>`;
}

function upToToday(rows) {
  const t = todayISO();
  const iso = (br) => br.split('/').reverse().join('-');
  return rows.filter((r) => iso(r.date) <= t);
}

function renderAF() {
  const rows = upToToday(state.data.af).slice().reverse();
  $('tab-af').innerHTML = `<h2>Extrato de AF</h2><p class="note">Movimentos até hoje, do mais recente para o mais antigo.</p>` +
    ledger(rows, [['Data', (r) => r.date], ['Movimento', (r) => r.text], ['AF', (r) => r.amount], ['Saldo', (r) => r.balance]], 'Nenhum movimento ainda.');
}

function renderBH() {
  const rows = state.data.bh.slice().reverse().map((r) => ({ ...r, _cls: r.forecast ? 'forecast' : '' }));
  $('tab-bh').innerHTML = `<h2>Banco de Horas</h2><p class="note">Linhas em itálico são previsões: o saldo real só muda quando você marca como pago ou descontado no app.</p>` +
    ledger(rows, [['Data', (r) => r.date], ['Movimento', (r) => r.text + (r.forecast ? ' (previsão)' : '')], ['Horas', (r) => r.amount], ['Saldo', (r) => r.balance]], 'Nenhum movimento ainda.');
}

for (const b of document.querySelectorAll('.tabs button')) {
  b.onclick = () => {
    for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('active', x === b);
    for (const t of document.querySelectorAll('.tab')) t.hidden = t.id !== 'tab-' + b.dataset.tab;
  };
}

// ---------- iCloud ----------
function setSync(text) { $('sync-state').textContent = text; }

function pickProfile() {
  const list = cloudProfiles();
  const picker = $('profile-picker');
  picker.hidden = list.length < 2;
  picker.innerHTML = list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  const chosen = list.find((p) => p.id === state.profileId) ?? list[0];
  if (!chosen) return null;
  picker.value = chosen.id;
  state.profileId = chosen.id;
  return chosen;
}

async function refreshFromCloud() {
  try {
    setSync('Sincronizando…');
    const changed = await pullChanges();
    const chosen = pickProfile();
    if (!chosen) {
      fail('Não encontramos dados do Offshore Scale no seu iCloud. Abra o app no iPhone com o mesmo Apple ID e confira se o iCloud está ligado para o app.');
      return;
    }
    if (changed || chosen.json !== state.profileJSON) { state.profileJSON = chosen.json; recompute(); }
    state.lastSync = new Date();
    setSync('Atualizado às ' + state.lastSync.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
  } catch (e) {
    setSync('Sem conexão com o iCloud');
    if (!state.data) fail(e.message || String(e));
  }
}

$('profile-picker').onchange = (e) => {
  state.profileId = e.target.value;
  state.profileJSON = cloudProfiles().find((p) => p.id === state.profileId)?.json;
  recompute();
};

let timer = null;
function startPolling() {
  clearInterval(timer);
  timer = setInterval(() => { if (document.visibilityState === 'visible') refreshFromCloud(); }, CONFIG.pollSeconds * 1000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.mode === 'cloud') refreshFromCloud(); });

// A virada do dia muda o Painel mesmo sem novos dados.
let lastDay = todayISO();
setInterval(() => { if (todayISO() !== lastDay) { lastDay = todayISO(); recompute(); } }, 60000);

async function startDemo() {
  state.mode = 'demo';
  show('loading');
  step('Abrindo a demonstração…');
  const resp = await fetch('demo.json', { cache: 'no-cache' });
  if (!resp.ok) return fail('Não foi possível abrir a demonstração (HTTP ' + resp.status + ').');
  const json = await resp.text();
  state.profileJSON = json;
  setSync('Demonstração (dados fictícios)');
  recompute();
}

async function main() {
  show('loading');
  try { await loadEngine(undefined, step); } catch (e) { return fail(e.message || 'Seu navegador não conseguiu carregar o motor de cálculo. Atualize o navegador e tente de novo.'); }
  step('Calculando…');
  $('demo-button').onclick = startDemo;
  if (new URLSearchParams(location.search).has('demo')) return startDemo();
  if (!cloudConfigured()) {
    $('signin-note').textContent = 'O login com Apple ID será liberado em breve.';
    show('welcome');
    return;
  }
  try {
    await setUpCloud({
      onSignedIn: () => { state.mode = 'cloud'; show('loading'); refreshFromCloud(); startPolling(); },
      onSignedOut: () => { state.mode = null; state.data = null; state.profileJSON = null; clearInterval(timer); setSync(''); show('welcome'); },
    });
  } catch (e) {
    $('signin-note').textContent = 'Não foi possível falar com o iCloud agora: ' + (e.message || e);
    show('welcome');
  }
}
main();

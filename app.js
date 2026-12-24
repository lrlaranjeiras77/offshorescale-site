import { loadEngine, compute, month as monthMarks, screen as engineScreen } from './engine.js?v=6620e3f5aa';
import { CONFIG } from './config.js';
import { setUpCloud, pullChanges, cloudProfiles, cloudConfigured } from './cloud.js';
import { icon, ICONS } from './icons.js';

const $ = (id) => document.getElementById(id);
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const ONLY_APP = 'Para lançar ou alterar, use o app no iPhone. A edição pela web vem na próxima etapa.';

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function shiftMonth(ym, delta) {
  let [y, m] = ym.split('-').map(Number);
  m += delta; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; }
  return `${y}-${String(m).padStart(2, '0')}`;
}
const monthTitle = (ym) => { const [y, m] = ym.split('-').map(Number); return `${cap(MONTHS[m - 1])} de ${y}`; };

const state = {
  mode: null, profileJSON: null, profileId: null, data: null, lastSync: null,
  tab: 'painel',
  stacks: { painel: [{ v: 'painel' }], calendario: [{ v: 'calendario', month: todayISO().slice(0, 7), year: false }], lancamentos: [{ v: 'lancamentos', seg: 0 }], mais: [{ v: 'mais' }] },
};

// ---------- Carregamento e erros ----------
function show(section) {
  for (const id of ['welcome', 'loading', 'error', 'app']) $(id).hidden = id !== section;
  if (section === 'loading') armWatchdog(); else clearTimeout(watchdog);
}
let stage = 'início';
function step(text) { stage = text; $('loading').textContent = text; }
let watchdog = null;
function armWatchdog() {
  clearTimeout(watchdog);
  watchdog = setTimeout(() => { if (!$('loading').hidden) fail('O carregamento demorou demais (etapa: ' + stage + '). Confira a internet e toque em Tentar de novo.'); }, 40000);
}
window.addEventListener('error', (e) => fail('Erro no site: ' + (e.message || e.error)));
window.addEventListener('unhandledrejection', (e) => fail('Erro no site: ' + (e.reason?.message || e.reason)));
function fail(msg) { $('error').innerHTML = `<p>${esc(msg)}</p><button onclick="location.reload()">Tentar de novo</button>`; show('error'); }
let toastTimer = null;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3500); }

// ---------- Navegação (abas com pilha de telas, como no iPhone) ----------
const top = () => state.stacks[state.tab].at(-1);
function push(route) { state.stacks[state.tab].push(route); render(true); }
function pop() { if (state.stacks[state.tab].length > 1) { state.stacks[state.tab].pop(); render(true); } }
function selectTab(tab) {
  if (tab === state.tab) state.stacks[tab] = [state.stacks[tab][0]]; // tocar de novo na aba volta ao início
  state.tab = tab;
  for (const b of document.querySelectorAll('#tabbar button')) b.classList.toggle('on', b.dataset.tab === tab);
  render(true);
}
for (const b of document.querySelectorAll('#tabbar button')) {
  b.querySelector('.ti').innerHTML = ICONS[b.querySelector('.ti').dataset.icon];
  b.onclick = () => selectTab(b.dataset.tab);
}

function recompute() {
  if (!state.profileJSON) return fail('Os dados vieram vazios. Toque em Tentar de novo.');
  let out;
  try { out = compute(state.profileJSON, todayISO()); } catch (e) { return fail('Erro no cálculo: ' + (e.message || e)); }
  if (out.error) return fail(out.error);
  state.data = out;
  render(false);
  show('app');
}

function render(scrollTop) {
  if (!state.data) return;
  const r = top();
  const el = $('screen');
  const white = r.v === 'painel' || r.v === 'calendario' || r.v === 'lancamentos-top';
  document.body.classList.toggle('white', white);
  el.classList.toggle('white', white);
  const views = { painel: viewPainel, calendario: viewCalendar, lancamentos: viewEntries, mais: viewMore, screen: viewScreen, soon: viewSoon };
  el.innerHTML = views[r.v](r);
  bind(el, r);
  if (scrollTop) window.scrollTo(0, 0);
}

function navbar({ title = '', large = false, plus = false } = {}) {
  const back = state.stacks[state.tab].length > 1;
  return `<div class="navbar">${back ? `<button class="circle-btn" data-act="back" aria-label="Voltar">${icon('back')}</button>` : '<span class="spacer"></span>'}
    ${!large && title ? `<div class="title">${esc(title)}</div>` : ''}
    ${plus ? `<button class="circle-btn" data-act="only-app" aria-label="Adicionar">${icon('plus')}</button>` : '<span class="spacer"></span>'}</div>
    ${large ? `${state.mode === 'demo' && state.stacks[state.tab].length === 1 ? '<div class="demo-tag">Demonstração (dados fictícios)</div>' : ''}<h1 class="large-title">${esc(title)}</h1>` : ''}`;
}

// ---------- Painel ----------
const CARD_ICONS = { 'Saldo AF': 'calclock', 'Banco de Horas': 'clockcircle', 'HE realizadas': 'hourglass', 'HE pagas': 'checkcircle', 'HE do mês': 'calclock', 'HE ACT': 'starcircle' };
const CARD_ROUTES = { 'Saldo AF': { v: 'screen', screen: 'af', segment: 0 }, 'Banco de Horas': { v: 'screen', screen: 'bh' },
  'HE do mês': { v: 'screen', screen: 'hemes' }, 'HE ACT': { v: 'screen', screen: 'heact' } };
function viewPainel() {
  const p = state.data.painel;
  const [y, m, d] = p.today.split('-').map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return navbar({ title: p.profileName || 'Painel', large: true }) + `
    <div class="status">
      <div>
        <span class="badge" style="background:${esc(p.badgeColor)}2E;color:${esc(p.badgeColor)}">${icon(p.badgeIcon)}${esc(p.badge)}</span>
        <h2>${esc(p.headline)}</h2>
      </div>
      <div class="today"><b>${d}</b><span>${MONTHS[m - 1]}</span><small>${wd}</small></div>
      <div class="next">
        ${p.nextBoarding ? `<div><small>Próximo embarque</small><b>${esc(p.nextBoarding)}</b></div>` : ''}
        ${p.nextDisembark ? `<div><small>Próximo desembarque</small><b>${esc(p.nextDisembark)}</b></div>` : ''}
      </div>
      ${p.big ? `<p class="big${p.small ? ' huge' : ''}">${esc(p.big)}</p>` : ''}
      ${p.small ? `<p class="small-line">${esc(p.small)}</p>` : ''}
    </div>
    ${p.weightPrompt ? `<button class="weight-prompt" data-go-health="1"><span class="ic">${ICONS.scale}</span><div><b>Dia de ${esc(p.weightPrompt)}</b><span>Registre seu peso de hoje</span></div><span class="ic plus">${ICONS.pluscircle}</span></button>` : ''}
    <div class="cards">
      ${p.cards.map((c, i) => `<button class="card${c.negative ? ' neg' : ''}" data-card="${i}"><span class="t">${icon(CARD_ICONS[c.title] || 'calclock')}${esc(c.title)}</span><b>${esc(c.value)}</b></button>`).join('')}
    </div>
    ${(p.alerts.length || p.pendings || p.conflicts) ? `
    <div class="alerts"><h3>Alertas</h3>
      ${p.alerts.map((a) => `<p>${icon('bell')}<span>${esc(a)}</span></p>`).join('')}
      ${p.conflicts ? `<p>${icon('branch')}<span>${p.conflicts === 1 ? '1 conflito de escala para decidir' : p.conflicts + ' conflitos de escala para decidir'}</span></p>` : ''}
      <p>${icon('warning')}<span>${p.pendings} pendência(s) para conferir</span></p>
    </div>` : ''}
    <button class="support" data-act="only-app-support">${icon('heart')}<div><b>Gostou do app?</b><span>Apoie o projeto</span></div></button>`;
}

// ---------- Calendário ----------
const LEGEND_COLORS = [['#FF9933', 'Embarque'], ['#B8E8B3', 'Folga'], ['#B3D9FF', 'Adm/sede'], ['#FFFFFF', 'Férias/neutro'], ['#FFB8B8', 'Atestado'], ['#EBD69E', 'Treinamento']];
function viewCalendar(r) {
  const [y, m] = r.month.split('-').map(Number);
  let body;
  if (r.year) {
    body = `<div class="year">${Array.from({ length: 12 }, (_, i) => {
      const ym = `${y}-${String(i + 1).padStart(2, '0')}`;
      const mm = monthMarks(ym);
      return `<button class="mini" data-ym="${ym}"><b>${String(i + 1).padStart(2, '0')}/${y}</b><span class="mgrid">${'<i></i>'.repeat(new Date(y, i, 1).getDay())}${mm.days.map((d) => `<i class="c" style="background:${esc(d.color || 'transparent')}"></i>`).join('')}</span></button>`;
    }).join('')}</div>`;
  } else {
    const cur = monthMarks(r.month);
    const today = todayISO();
    const cells = cur.days.map((d) => `<button class="day${d.bordered ? ' bordered' : ''}${d.shift && (d.ticket || d.lodging) ? ' raised' : ''}${d.date === today ? ' is-today' : ''}" style="background:${esc(d.color || 'transparent')}" data-date="${d.date}">
        ${d.personal ? `<span class="mk star">${ICONS.starfill}</span>` : ''}${d.offSchedule ? `<span class="mk plus">${ICONS.plus}</span>` : ''}
        <span class="num${d.holiday ? ' hol' : ''}">${Number(d.date.slice(8))}</span>
        <span class="arr">${d.disembark ? icon('arrowdown') : ''}${d.embark ? icon('arrowup') : ''}</span>${d.shift ? `<span class="shift">${d.shift === 'Dia' ? ICONS.sunfill : ICONS.moonfill}${esc(d.shift)}</span>` : ''}
        ${d.overtime ? '<span class="mk he"></span>' : ''}${d.ticket ? `<span class="mk plane">${ICONS.airplane}</span>` : ''}${d.lodging ? `<span class="mk bed">${ICONS.bed}</span>` : ''}${d.letter ? `<span class="mk letter">${esc(d.letter)}</span>` : ''}
      </button>`).join('');
    const sw = (inner) => `<span class="sw">${inner}</span>`;
    body = `<div class="cal-month"><button data-act="prev" aria-label="Mês anterior">${icon('back')}</button><h2>${monthTitle(r.month)}</h2><button data-act="next" aria-label="Próximo mês">${icon('chevron')}</button></div>
      <div class="grid">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((w) => `<span class="wd">${w}</span>`).join('')}${'<span></span>'.repeat(new Date(y, m - 1, 1).getDay())}${cells}</div>
      <div class="legend">
        ${LEGEND_COLORS.map(([c, t]) => `<span>${sw(`<i style="background:${c}"></i>`)}${t}</span>`).join('')}
        <span>${sw(icon('arrowup'))}Embarque</span><span>${sw(icon('arrowdown'))}Desembarque</span>
        <span>${sw(`<span class="ic" style="color:var(--off)">${ICONS.plus}</span>`)}Extra/prorrog./permuta</span>
        <span>${sw('<span class="dot"></span>')}HE</span><span>${sw(`<span class="ic" style="color:var(--personal)">${ICONS.starfill}</span>`)}Pessoal</span>
        <span>${sw(`<span class="ic" style="color:var(--personal)">${ICONS.airplane}</span>`)}Passagem</span>
        <span>${sw(`<span class="ic" style="color:var(--personal)">${ICONS.bed}</span>`)}Hospedagem</span>
        <span>${sw('<span class="hol">12</span>')}<span class="hol">Feriado</span></span>
        <span>${sw('<b class="lt">F</b>')}Folga com Banco de Horas</span><span>${sw('<b class="lt">A</b>')}Abono</span><span>${sw('<b class="lt">FE</b>')}Férias</span>
      </div>`;
  }
  return navbar({ title: 'Calendário' }) + `<div class="seg"><button data-year="0" class="${r.year ? '' : 'on'}">Mês</button><button data-year="1" class="${r.year ? 'on' : ''}">Ano</button></div>` + body;
}

// ---------- Telas em lista (mesmo conteúdo do app, vindo do motor) ----------
function rowHTML(x, i) {
  const val = x.value != null ? `<span class="value${x.negative ? ' neg' : ''}">${esc(x.value)}</span>` : '';
  const lead = x.icon ? `<span class="lead">${ICONS[{ 'star.fill': 'starfill', 'plus.circle': 'pluscircle' }[x.icon] || x.icon] || ''}</span>` : '';
  switch (x.kind) {
    case 'labeled':
      return `<div class="row${x.secondary ? ' small' : ''}"><span class="grow${x.bold ? ' head' : ''}">${esc(x.title)}</span>${val}</div>`;
    case 'note':
      return `<div class="row"><span class="grow note">${esc(x.title)}</span></div>`;
    case 'text':
      return `<div class="row"><span class="grow">${esc(x.title)}</span></div>`;
    case 'warning':
      return `<div class="row"><span class="ic warn" style="width:20px;height:20px">${ICONS.warning}</span><span class="grow warn">${esc(x.title)}</span></div>`;
    case 'action':
      return `<button class="row action${x.negative ? ' neg' : ''}${x.icon ? ' with-icon' : ''}" data-act="only-app">${lead}<span class="grow">${esc(x.title)}</span></button>`;
    case 'check':
      return `<div class="row"><span class="grow">${x.caption ? `<div class="cap">${esc(x.caption)}</div>` : ''}${esc(x.title)}</span><button class="check${x.checked ? ' on' : ''}" data-act="only-app" aria-label="${x.checked ? 'Pago' : 'A receber'}"></button></div>`;
    case 'ledger':
      return `<div class="row${x.secondary ? ' secondary' : ''}"><span class="grow">${x.caption ? `<div class="cap">${esc(x.caption)}</div>` : ''}<span style="font-size:15px">${esc(x.title)}</span></span>
        <span class="amt"><span style="color:${x.negative ? 'var(--red)' : 'inherit'}">${esc(x.value)}</span><small>${esc(x.balance)}</small></span>
        ${x.checked ? `<span class="ic" style="width:22px;height:22px;color:var(--green)">${ICONS.checkcircle}</span>` : ''}</div>`;
    case 'headline':
      return `<div class="row${x.target ? ' tap' : ''}${lead ? ' with-icon' : ''}" ${x.target ? 'data-act="only-app"' : ''}>${lead}<span class="grow">${x.caption && !x.subtitle ? `<div class="cap">${esc(x.caption)}</div>` : ''}<div class="head">${esc(x.title)}</div>${x.subtitle ? `<div class="sub">${esc(x.subtitle)}</div>` : ''}${x.caption && x.subtitle ? `<div class="cap">${esc(x.caption)}</div>` : ''}</span>${val}${x.target ? `<span class="chev">${ICONS.chevron}</span>` : ''}</div>`;
    case 'disclosure':
      return `<button class="row disclosure tap" data-disc="${i}"><span class="grow">${esc(x.title)}</span><span class="tri">${ICONS.chevron}</span></button><div class="disc-body" data-body="${i}" hidden>${(x.children || []).map((c) => rowHTML(c)).join('')}</div>`;
    case 'link':
      return `<button class="row tap with-icon" data-go="${esc(x.target)}">${lead}<span class="grow">${esc(x.title)}</span><span class="chev">${ICONS.chevron}</span></button>`;
    case 'chart':
      return `<div class="row chart">${weightChart(x.children || [])}</div>`;
    case 'more':
      return `<button class="row action" data-seg="1"><span class="grow">${esc(x.title)}</span></button>`;
    default:
      return '';
  }
}
// Gráfico do peso (Saúde), como o do app: linha azul e pontos por momento (embarque laranja, desembarque verde, outro cinza).
function weightChart(pts) {
  const W = 320, H = 196, L = 34, R = 10, T = 20, B = 40;
  const vs = pts.map((p) => Number(p.value)), ts = pts.map((p) => new Date(p.title + 'T12:00:00').getTime());
  const lo = Math.min(...vs) - 1, hi = Math.max(...vs) + 1, t0 = Math.min(...ts), t1 = Math.max(...ts) || t0 + 1;
  const x = (t) => L + (t1 === t0 ? (W - L - R) / 2 : ((t - t0) / (t1 - t0)) * (W - L - R)), y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const color = { Embarque: '#FF9500', Desembarque: '#34C759' };
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#E5E5EA"/><text x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${v.toFixed(0)}</text>`).join('');
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(ts[i]).toFixed(1)},${y(vs[i]).toFixed(1)}`).join('');
  const dots = pts.map((p, i) => `<circle cx="${x(ts[i]).toFixed(1)}" cy="${y(vs[i]).toFixed(1)}" r="4" fill="${color[p.caption] || '#8E8E93'}"/>`).join('');
  const fmt = (t) => new Date(t).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const legend = ['Embarque', 'Desembarque', 'Outro dia'].map((k, i) => `<circle cx="${L + i * 95}" cy="${H - 8}" r="4" fill="${color[k] || '#8E8E93'}"/><text x="${L + 8 + i * 95}" y="${H - 4}">${k}</text>`).join('');
  return `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Gráfico do peso">${ticks}<text x="4" y="11">kg</text>
    <path d="${line}" fill="none" stroke="var(--tint)" stroke-width="2"/>${dots}
    <text x="${L}" y="${H - B + 16}">${fmt(t0)}</text><text x="${W - R}" y="${H - B + 16}" text-anchor="end">${fmt(t1)}</text>${legend}</svg>`;
}
function sectionsHTML(sections) {
  return sections.map((s) => s.rows.length || s.header ? `<div class="section">${s.header ? `<div class="section-header">${esc(s.header)}</div>` : ''}
    ${s.rows.length ? `<div class="group">${s.rows.map((x, i) => rowHTML(x, i)).join('')}</div>` : ''}
    ${s.footer ? `<div class="section-footer">${esc(s.footer)}</div>` : ''}</div>` : '').join('');
}

function requestScreen(r) {
  return engineScreen({ screen: r.screen, month: r.month, date: r.date, segment: r.segment ?? 0, today: todayISO() });
}
function viewScreen(r) {
  const s = requestScreen(r);
  if (s.error) return navbar({ title: 'Erro' }) + `<p class="note">${esc(s.error)}</p>`;
  const segs = s.segments ? `<div class="seg">${s.segments.map((t, i) => `<button data-seg="${i}" class="${i === s.segment ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>` : '';
  const nav = s.monthNav ? `<div class="month-nav"><button data-act="prev" aria-label="Mês anterior">${icon('back')}</button><h2>${esc(s.monthNav)}</h2><button data-act="next" aria-label="Próximo mês">${icon('chevron')}</button></div>` : '';
  let middle;
  if (segs && s.monthNavInCard) middle = `<div class="section"><div class="group">${segs}${nav}</div></div>`;
  else if (segs) middle = `<div class="section"><div class="group" style="padding-bottom:10px">${segs}</div></div>`;
  else middle = nav ? `<div class="section"><div class="group">${nav}</div></div>` : '';
  return navbar({ title: s.title, large: s.largeTitle, plus: s.plusButton }) + sectionsHTML(s.top) + middle + sectionsHTML(s.sections);
}

function viewEntries(r) {
  const s = engineScreen({ screen: 'entries', segment: r.seg, today: todayISO() });
  return navbar({ title: s.title, large: true, plus: true })
    + `<div class="seg">${s.segments.map((t, i) => `<button data-seg="${i}" class="${i === r.seg ? 'on' : ''}">${esc(t)}</button>`).join('')}</div>`
    + sectionsHTML(s.sections);
}

function viewSoon(r) {
  return navbar({ title: r.title }) + `<div class="section"><div class="group"><div class="row"><span class="grow note">Esta tela ainda não está na versão web. Abra no app do iPhone; ela chega aqui nas próximas etapas.</span></div></div></div>`;
}

// ---------- Mais ----------
const MORE = [
  ['Controles', [['calclock', 'Extrato AF', { v: 'screen', screen: 'af', segment: 0 }], ['clockalert', 'Horas extras'], ['clockcircle', 'Banco de Horas', { v: 'screen', screen: 'bh' }],
    ['airplane', 'Viagens e gastos'], ['star', 'Compromissos pessoais'], ['healthsq', 'Saúde', { v: 'screen', screen: 'health', segment: 0 }], ['flag', 'Feriados'], ['warning', 'Pendências'], ['book', 'Manual do app']]],
  ['Relatórios', [['docrich', 'Gerar e compartilhar']]],
  ['Configurações', [['person', 'Perfil e escala'], ['doc', 'ACT vigente (PDF)'], ['people', 'Perfis'], ['apps', 'Notificações, Calendário e iCloud'],
    ['lock', 'Privacidade e dados'], ['history', 'Histórico de auditoria'], ['heart', 'Apoie o projeto'], ['info', 'Sobre']]],
];
function viewMore() {
  const list = cloudProfiles();
  const account = state.mode === 'demo'
    ? `<div class="row"><span class="grow">Modo</span><span class="value">Demonstração</span></div><button class="row action" data-act="exit-demo"><span class="grow">Sair da demonstração</span></button>`
    : `<div class="row"><span class="grow">iCloud</span><span class="value">${esc(state.lastSync ? 'Atualizado às ' + state.lastSync.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'Sincronizando…')}</span></div>
       ${list.length > 1 ? `<div class="row"><span class="grow">Perfil</span><select id="profile-picker">${list.map((p) => `<option value="${esc(p.id)}" ${p.id === state.profileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>` : ''}
       <div class="row"><span class="grow">Sair do Apple ID neste navegador</span><span id="signout-slot"></span></div>`;
  return navbar({ title: 'Mais', large: true }) + MORE.map(([h, items]) => `<div class="section"><div class="section-header">${h}</div><div class="group">
      ${items.map(([ic, t, route], i) => `<button class="row tap with-icon" data-more="${esc(h)}|${i}"><span class="lead">${ICONS[ic]}</span><span class="grow">${esc(t)}</span><span class="chev">${ICONS.chevron}</span></button>`).join('')}
    </div></div>`).join('')
    + `<div class="section"><div class="section-header">Versão web</div><div class="group">${account}</div>
       <div class="section-footer">O site lê os mesmos dados do app no seu iCloud e atualiza sozinho. <a href="privacidade.html">Privacidade</a> · <a href="suporte.html">Suporte</a></div></div>`;
}

// ---------- Eventos de toque ----------
function bind(el, r) {
  for (const b of el.querySelectorAll('[data-act]')) {
    b.onclick = () => {
      const a = b.dataset.act;
      if (a === 'back') return pop();
      if (a === 'only-app') return toast(ONLY_APP);
      if (a === 'only-app-support') return toast('O apoio ao projeto é feito pelo app no iPhone (Mais › Apoie o projeto).');
      if (a === 'exit-demo') { location.href = location.pathname; return; }
      if (a === 'prev' || a === 'next') {
        const d = a === 'prev' ? -1 : 1;
        r.month = shiftMonth(r.month || todayISO().slice(0, 7), d);
        return render(false);
      }
    };
  }
  for (const b of el.querySelectorAll('[data-year]')) b.onclick = () => { r.year = b.dataset.year === '1'; render(false); };
  for (const b of el.querySelectorAll('.mini')) b.onclick = () => { r.month = b.dataset.ym; r.year = false; render(true); };
  for (const b of el.querySelectorAll('.day')) b.onclick = () => push({ v: 'screen', screen: 'day', date: b.dataset.date });
  for (const b of el.querySelectorAll('[data-seg]')) b.onclick = () => { if (r.v === 'lancamentos') r.seg = Number(b.dataset.seg); else r.segment = Number(b.dataset.seg); render(false); };
  for (const b of el.querySelectorAll('[data-card]')) b.onclick = () => {
    const c = state.data.painel.cards[Number(b.dataset.card)];
    push(CARD_ROUTES[c.title] ? { ...CARD_ROUTES[c.title] } : { v: 'soon', title: c.title });
  };
  for (const b of el.querySelectorAll('[data-disc]')) b.onclick = () => {
    const body = b.nextElementSibling; body.hidden = !body.hidden; b.classList.toggle('open', !body.hidden);
  };
  for (const b of el.querySelectorAll('[data-more]')) b.onclick = () => {
    const [h, i] = b.dataset.more.split('|');
    const [, t, route] = MORE.find(([x]) => x === h)[1][Number(i)];
    push(route ? { ...route } : { v: 'soon', title: t });
  };
  for (const b of el.querySelectorAll('[data-go-health]')) b.onclick = () => push({ v: 'screen', screen: 'health', segment: 0 });
  const picker = el.querySelector('#profile-picker');
  if (picker) picker.onchange = () => {
    state.profileId = picker.value;
    state.profileJSON = cloudProfiles().find((p) => p.id === state.profileId)?.json;
    recompute();
  };
  const slot = el.querySelector('#signout-slot');
  if (slot) { const so = $('apple-sign-out-button'); so.hidden = false; slot.appendChild(so); }
}

// ---------- iCloud ----------
function pickProfile() {
  const list = cloudProfiles();
  const chosen = list.find((p) => p.id === state.profileId) ?? list[0];
  if (chosen) state.profileId = chosen.id;
  return chosen ?? null;
}
async function refreshFromCloud() {
  try {
    const changed = await pullChanges();
    const chosen = pickProfile();
    if (!chosen) {
      fail('Não encontramos dados do Offshore Scale no seu iCloud. Abra o app no iPhone com o mesmo Apple ID e confira se o iCloud está ligado para o app.');
      return;
    }
    state.lastSync = new Date();
    if (changed || chosen.json !== state.profileJSON) { state.profileJSON = chosen.json; recompute(); }
  } catch (e) {
    if (!state.data) fail(e.message || String(e));
  }
}
let timer = null;
function startPolling() {
  clearInterval(timer);
  timer = setInterval(() => { if (document.visibilityState === 'visible') refreshFromCloud(); }, CONFIG.pollSeconds * 1000);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.mode === 'cloud') refreshFromCloud(); });
let lastDay = todayISO();
setInterval(() => { if (todayISO() !== lastDay) { lastDay = todayISO(); recompute(); } }, 60000);

async function startDemo() {
  state.mode = 'demo';
  show('loading');
  step('Abrindo a demonstração…');
  const resp = await fetch('demo.json', { cache: 'no-cache' });
  if (!resp.ok) return fail('Não foi possível abrir a demonstração (HTTP ' + resp.status + ').');
  state.profileJSON = await resp.text();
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
      onSignedIn: () => { state.mode = 'cloud'; show('loading'); step('Lendo seus dados no iCloud…'); refreshFromCloud(); startPolling(); },
      onSignedOut: () => { state.mode = null; state.data = null; state.profileJSON = null; clearInterval(timer); show('welcome'); },
    });
  } catch (e) {
    $('signin-note').textContent = 'Não foi possível falar com o iCloud agora: ' + (e.message || e);
    show('welcome');
  }
}
main();

'use strict';

const CLASSES = ['우리반', '3-1', '3-2', '4-1', '4-2', '5-1', '5-2', '6-1', '6-2'];
const DEFAULT_ROWS = 4;
const DEFAULT_COLS = 6;
const MAX_DIMENSION = 10;
const STORAGE_KEY = 'seat-app:v1';
const MUTE_KEY = 'seat-app:muted';
const DRAW_MS = 3000;

const $ = (id) => document.getElementById(id);
const input = $('name-input');
const grid = $('desk-grid');

const emptySeats = (count) => Array.from({ length: count }, () => ({ name: '', pinned: false }));
const parseNames = (text) => text.split(/[\n,]+/).map((n) => n.trim()).filter(Boolean);
const label = (id) => id === '우리반' ? '우리반' : id.replace('-', '학년 ') + '반';

let state = load();
let selected = null; // 교환하려고 먼저 누른 자리
let drawing = false;
let layoutEditing = false;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch (e) {
  console.error(e);
}

function load() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
  } catch (e) {
    console.error(e);
  }
  const classes = {};
  for (const id of CLASSES) {
    const c = (saved.classes && saved.classes[id]) || {};
    classes[id] = {
      roster: typeof c.roster === 'string' ? c.roster : '',
      rows: Number.isInteger(c.rows) && c.rows >= 1 && c.rows <= MAX_DIMENSION ? c.rows : DEFAULT_ROWS,
      cols: Number.isInteger(c.cols) && c.cols >= 1 && c.cols <= MAX_DIMENSION ? c.cols : DEFAULT_COLS,
      seats: Array.isArray(c.seats) ? c.seats : [],
    };
  }
  for (const id of CLASSES) {
    const cls = classes[id];
    const count = cls.rows * cls.cols;
    cls.seats = cls.seats.slice(0, count);
    while (cls.seats.length < count) cls.seats.push({ name: '', pinned: false });
    cls.seats = cls.seats.map((seat) => ({
      name: typeof seat?.name === 'string' ? seat.name : '',
      pinned: Boolean(seat?.pinned),
    }));
  }
  return { current: CLASSES.includes(saved.current) ? saved.current : CLASSES[0], classes };
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  } catch (e) {
    console.error(e);
    toast('저장할 수 없습니다. 브라우저 저장 공간 설정을 확인하세요.');
  }
}

const current = () => state.classes[state.current];

// 명단이 바뀌어도 남아 있는 학생은 자리를 지키고, 새 학생만 빈자리에 앉힌다.
function syncSeats(cls) {
  const waiting = parseNames(cls.roster);
  for (const seat of cls.seats) {
    if (!seat.name) continue;
    const i = waiting.indexOf(seat.name);
    if (i >= 0) {
      waiting.splice(i, 1);
    } else {
      seat.name = '';
      seat.pinned = false;
    }
  }
  for (const seat of cls.seats) {
    if (!waiting.length) break;
    if (!seat.name && !seat.pinned) seat.name = waiting.shift();
  }
}

function renderClassList() {
  $('class-list').replaceChildren(...CLASSES.map((id) => {
    const btn = document.createElement('button');
    btn.classList.toggle('active', id === state.current);
    btn.setAttribute('aria-pressed', id === state.current);
    btn.classList.add('glass');
    btn.textContent = id;
    btn.setAttribute('aria-label', label(id));
    btn.addEventListener('click', () => selectClass(id));
    return btn;
  }));
}

function renderCount() {
  const capacity = current().rows * current().cols;
  const n = parseNames(current().roster).length;
  $('count').textContent = n > capacity ? `${n}명 (${n - capacity}명 자리 없음)` : `${n} / ${capacity}명`;
  $('count').classList.toggle('over', n > capacity);
}

function renderLayoutControls() {
  $('rows-input').value = current().rows;
  $('cols-input').value = current().cols;
  $('rows-input').disabled = drawing;
  $('cols-input').disabled = drawing;
  const button = $('btn-layout-toggle');
  button.textContent = layoutEditing ? '이동 완료' : '책상 이동';
  button.setAttribute('aria-pressed', String(layoutEditing));
  button.classList.toggle('active', layoutEditing);
  $('layout-hint').textContent = layoutEditing ? '책상을 끌거나 두 자리를 차례로 눌러 위치를 바꾸세요.' : '행·열을 바꾸거나 책상 이동을 눌러 배치를 편집하세요.';
}

function setLayoutDimension(key, value) {
  const next = Math.max(1, Math.min(MAX_DIMENSION, Number(value) || 1));
  const cls = current();
  cls[key] = next;
  const count = cls.rows * cls.cols;
  cls.seats = cls.seats.slice(0, count);
  while (cls.seats.length < count) cls.seats.push({ name: '', pinned: false });
  syncSeats(cls);
  selected = null;
  save();
  renderCount();
  renderLayoutControls();
  renderGrid();
}

function swapDesks(a, b) {
  const seats = current().seats;
  selected = null;
  if (a !== b) {
    [seats[a], seats[b]] = [seats[b], seats[a]];
    save();
  }
  renderGrid();
}

function renderGrid() {
  const cls = current();
  grid.style.gridTemplateColumns = `repeat(${cls.cols}, minmax(0, 1fr))`;
  grid.style.gridTemplateRows = `repeat(${cls.rows}, minmax(0, 1fr))`;
  grid.classList.toggle('layout-editing', layoutEditing);
  grid.replaceChildren(...cls.seats.map((seat, i) => {
    const desk = document.createElement('div');
    desk.className = 'desk';
    desk.classList.toggle('empty', !seat.name);
    desk.classList.toggle('pinned', seat.pinned);
    desk.classList.toggle('selected', selected === i);

    const body = document.createElement('button');
    body.className = 'seat';
    body.textContent = seat.name;
    body.setAttribute('aria-label', `${i + 1}번 자리 ${seat.name || '빈 자리'}`);
    body.draggable = true;
    body.addEventListener('click', () => pickSeat(i));
    body.addEventListener('dragstart', (e) => e.dataTransfer.setData(layoutEditing ? 'text/x-desk' : 'text/x-seat', String(i)));

    desk.addEventListener('dragover', (e) => {
      const type = layoutEditing ? 'text/x-desk' : 'text/x-seat';
      if (!e.dataTransfer.types.includes(type)) return;
      e.preventDefault();
      desk.classList.add('over');
    });
    desk.addEventListener('dragleave', () => desk.classList.remove('over'));
    desk.addEventListener('drop', (e) => {
      e.preventDefault();
      desk.classList.remove('over');
      const from = e.dataTransfer.getData(layoutEditing ? 'text/x-desk' : 'text/x-seat');
      if (from === '') return;
      if (layoutEditing) swapDesks(Number(from), i);
      else swap(Number(from), i);
    });

    const pin = document.createElement('button');
    pin.className = 'pin';
    pin.textContent = '📌'; pin.setAttribute('aria-label', seat.pinned ? '자리 고정 해제' : '자리 고정');
    pin.setAttribute('aria-pressed', seat.pinned);
    pin.addEventListener('click', () => {
      seat.pinned = !seat.pinned;
      save();
      renderGrid();
    });

    desk.append(body, pin);
    return desk;
  }));
}
function render() {
  $('class-title').textContent = label(state.current);
  input.value = current().roster;
  renderClassList();
  renderCount();
  renderLayoutControls();
  renderGrid();
}

function selectClass(id) {
  state.current = id;
  selected = null;
  layoutEditing = false;
  save();
  render();
}

function pickSeat(i) {
  if (selected === null) {
    selected = i;
    renderGrid();
  } else if (selected === i) {
    selected = null;
    renderGrid();
  } else if (layoutEditing) {
    swapDesks(selected, i);
  } else {
    swap(selected, i);
  }
}

// 고정 표시는 자리에 남고, 앉은 학생만 바뀐다.
function swap(a, b) {
  const seats = current().seats;
  selected = null;
  if (a !== b) {
    [seats[a].name, seats[b].name] = [seats[b].name, seats[a].name];
    save();
  }
  renderGrid();
}

function shuffle() {
  if (drawing) return;
  const cls = current();
  const seats = cls.seats.map((s) => ({ ...s }));
  const free = seats.filter((s) => !s.pinned);
  if (!parseNames(cls.roster).length) return toast('먼저 학생 명단을 입력하세요.');
  if (!free.length) return toast('모든 자리가 고정되어 있습니다.');

  // 고정 학생을 뺀 전체 명단에서 뽑아, 정원을 넘는 학생도 기회를 갖는다.
  const names = parseNames(cls.roster);
  for (const seat of seats) {
    if (seat.pinned && seat.name) names.splice(names.indexOf(seat.name), 1);
  }
  const pool = [...names];
  for (let i = names.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [names[i], names[j]] = [names[j], names[i]];
  }
  // 학생 수가 적으면 앞쪽(칠판 쪽) 자리부터 채운다.
  free.forEach((seat, i) => { seat.name = names[i] || ''; });

  draw(cls, seats, pool);
}

// 3초 동안 이름을 섞어 보여준 뒤 한꺼번에 확정한다.
function draw(cls, result, pool) {
  const roster = cls.roster;
  selected = null;
  renderGrid();
  setDrawing(true);
  drumroll();

  const rolling = [...grid.children].filter((_, i) => !result[i].pinned && result[i].name);
  const roll = () => {
    for (const desk of rolling) {
      desk.classList.add('rolling');
      desk.classList.remove('empty');
      desk.querySelector('.seat').textContent = pool[Math.floor(Math.random() * pool.length)] || '';
    }
  };
  roll();
  const timer = setInterval(roll, 80);

  setTimeout(() => {
    clearInterval(timer);
    setDrawing(false);
    // 뽑는 동안 다른 탭에서 명단이 바뀌었으면 결과를 버린다.
    if (current().roster !== roster) {
      render();
      return toast('명단이 바뀌어 다시 뽑아야 합니다.');
    }
    current().seats = result;
    save();
    renderGrid();
    for (const desk of grid.children) {
      if (!desk.classList.contains('empty')) desk.classList.add('revealed');
    }
    toast('자리가 정해졌습니다!');
  }, DRAW_MS);
}

function setDrawing(on) {
  drawing = on;
  for (const el of [$('class-list'), document.querySelector('.roster'), grid, $('btn-png'), $('btn-print'), document.querySelector('.layout-tools')]) {
    el.inert = on;
  }
}

let audio;
let master;
// "두구두구" 북소리가 점점 빨라지고 커지다가 "둥!"으로 끝난다.
function drumroll() {
  try {
    audio = audio || new AudioContext();
    audio.resume();
    if (master) master.disconnect();
    master = audio.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(audio.destination);

    const start = audio.currentTime + 0.02;
    const end = start + DRAW_MS / 1000;
    let t = start;
    let n = 0;
    while (t < end - 0.12) {
      const progress = (t - start) / (end - start);
      drum(t, n % 2 ? 110 : 135, 0.18 + 0.35 * progress, 0.12);
      t += 0.15 - 0.09 * progress;
      n++;
    }
    drum(end, 90, 1, 0.9);
    drum(end, 180, 0.4, 0.3);
  } catch (e) {
    console.error(e); // 소리를 낼 수 없어도 뽑기는 계속한다.
  }
}

function drum(time, freq, volume, length) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq * 1.6, time);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.6, time + length);
  gain.gain.setValueAtTime(volume, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + length);
  osc.connect(gain).connect(master);
  osc.start(time);
  osc.stop(time + length);
}

function renderSound() {
  $('btn-sound').textContent = muted ? '소리 꺼짐' : '소리 켜짐';
  $('btn-sound').setAttribute('aria-pressed', !muted);
}

function toggleSound() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 1;
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch (e) {
    console.error(e);
  }
  renderSound();
}

function resetSeats() {
  if (!confirm(`${label(state.current)} 자리를 명단 순서로 되돌리고 고정을 모두 해제할까요?`)) return;
  current().seats = emptySeats(current().rows * current().cols);
  syncSeats(current());
  selected = null;
  save();
  renderGrid();
}

function clearRoster() {
  if (!confirm(`${label(state.current)} 명단과 자리 배치를 삭제할까요? 되돌릴 수 없습니다.`)) return;
  const cls = current();
  state.classes[state.current] = { roster: '', rows: cls.rows, cols: cls.cols, seats: emptySeats(cls.rows * cls.cols) };
  selected = null;
  save();
  render();
}

async function exportPng() {
  const W = 1200, H = 760, PAD = 40, GAP = 16;
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const font = (size) => `800 ${size}px "WantedSansVariable", sans-serif`;
  const used = `${label(state.current)}칠판${current().seats.map((s) => s.name).join('')}`;
  try {
    await document.fonts.load(font(34), used);
  } catch (e) {
    console.error(e);
  }
  const text = (str, x, y, size, color, maxWidth) => {
    ctx.fillStyle = color;
    ctx.font = font(size);
    ctx.fillText(str, x, y, maxWidth);
  };

  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  text(label(state.current), W / 2, 50, 32, '#0f2a4a');
  ctx.strokeStyle = '#0f2a4a';
  ctx.strokeRect(W * 0.25, 95, W * 0.5, 50);
  text('칠판', W / 2, 120, 22, '#0f2a4a');

  const { rows, cols, seats } = current();
  const w = (W - PAD * 2 - GAP * (cols - 1)) / cols;
  const h = Math.min(w * 0.7, (H - 220 - PAD - GAP * (rows - 1)) / rows);
  const gridHeight = rows * h + (rows - 1) * GAP;
  const top = 180 + Math.max(0, (H - 180 - PAD - gridHeight) / 2);
  seats.forEach((seat, i) => {
    const x = PAD + (i % cols) * (w + GAP);
    const y = top + Math.floor(i / cols) * (h + GAP);
    ctx.strokeStyle = '#0f2a4a';
    ctx.strokeRect(x, y, w, h);
    text(seat.name, x + w / 2, y + h / 2, 34, '#0f2a4a', w - 16);
  });

  canvas.toBlob((blob) => {
    if (!blob) return toast('이미지를 만들지 못했습니다.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `자리뽑기_${state.current}_${new Date().toLocaleDateString('sv')}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}

let toastTimer;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

input.addEventListener('input', () => {
  current().roster = input.value;
  syncSeats(current());
  selected = null;
  save();
  renderClassList();
  renderCount();
  renderGrid();
});
$('rows-input').addEventListener('change', () => setLayoutDimension('rows', $('rows-input').value));
$('cols-input').addEventListener('change', () => setLayoutDimension('cols', $('cols-input').value));
$('btn-layout-toggle').addEventListener('click', () => {
  layoutEditing = !layoutEditing;
  selected = null;
  renderLayoutControls();
  renderGrid();
});
$('btn-shuffle').addEventListener('click', shuffle);
$('btn-reset').addEventListener('click', resetSeats);

$('btn-png').addEventListener('click', exportPng);
$('btn-print').addEventListener('click', () => window.print());
$('btn-sound').addEventListener('click', toggleSound);

// 다른 탭에서 저장한 내용을 덮어쓰지 않도록 다시 불러온다.
window.addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY) return;
  const mine = state.current;
  state = load();
  state.current = mine;
  selected = null;
  render();
});

render();
renderSound();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
}

$('btn-start').addEventListener('click', () => {
  document.body.classList.remove('start-screen');
  $('welcome').hidden = true;
  $('class-list').querySelector('button')?.focus();
});
$('btn-home').addEventListener('click', () => {
  if (drawing) return;
  document.body.classList.add('start-screen');
  $('welcome').hidden = false;
  $('btn-start').focus();
});
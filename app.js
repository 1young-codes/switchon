'use strict';
/*
 * 스위치온 28일 체크리스트
 *
 * 구역
 *   1. 날짜 도우미 (휴대폰 현지 날짜만 사용)
 *   2. 저장 (localStorage)
 *   3. 규칙 계산 (일차, 단식일, 끼니, 할 일)
 *   4. 화면 도우미 (모달, 그리기)
 *   5. 화면: 처음 설정 / 준비기 / 오늘 / 완료
 *   6. 단식일 옮기기, 4주차 횟수
 *   7. 조정 (4일차 건너뛰기, 주차 반복, 준비기로 돌아가기)
 *   8. 달력
 *   9. 설정
 *  10. 버튼 동작 연결, 시작
 *
 * 규칙은 모두 rules.json에서 읽습니다. 코드 안에 규칙을 적지 않습니다.
 */

// ===================================================================
// 1. 날짜 도우미
//    날짜는 항상 "YYYY-MM-DD" 문자열. toISOString()은 쓰지 않습니다
//    (UTC로 바뀌어 한국 시간 오전 9시 전에 하루가 밀림).
// ===================================================================
const DateUtil = {
  fromDate(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  },
  today() {
    return DateUtil.fromDate(new Date());
  },
  toDate(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  },
  add(s, n) {
    const d = DateUtil.toDate(s);
    d.setDate(d.getDate() + n);
    return DateUtil.fromDate(d);
  },
  // a − b (일수). 서머타임 영향을 받지 않도록 연·월·일 숫자로만 계산
  diff(a, b) {
    const [ya, ma, da] = a.split('-').map(Number);
    const [yb, mb, db] = b.split('-').map(Number);
    return Math.round((Date.UTC(ya, ma - 1, da) - Date.UTC(yb, mb - 1, db)) / 86400000);
  },
  isValid(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return DateUtil.fromDate(DateUtil.toDate(s)) === s;
  },
  label(s) {
    const d = DateUtil.toDate(s);
    const w = '일월화수목금토'[d.getDay()];
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${w})`;
  },
  short(s) {
    const d = DateUtil.toDate(s);
    const w = '일월화수목금토'[d.getDay()];
    return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
  },
};

// ===================================================================
// 2. 저장
//    switchon.settings: 시작일, 조정값, 선택 항목, 단식일 설정
//    switchon.checks:   { "2026-12-03": ["meal_아침", "water", ...] }
// ===================================================================
const KEY_SETTINGS = 'switchon.settings';
const KEY_CHECKS = 'switchon.checks';

function readJSON(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch (e) {
    return fallback;
  }
}

function normalizeSettings(s) {
  return {
    startDate: s.startDate,
    adjustments: Array.isArray(s.adjustments) ? s.adjustments : [],
    optionalOff: Array.isArray(s.optionalOff) ? s.optionalOff : [],
    fasting_overrides: (s.fasting_overrides && typeof s.fasting_overrides === 'object') ? s.fasting_overrides : {},
    week4_count: s.week4_count || null,
  };
}

const Store = {
  settings: null,
  checks: {},

  load() {
    const s = readJSON(KEY_SETTINGS, null);
    this.settings = (s && DateUtil.isValid(s.startDate)) ? normalizeSettings(s) : null;
    const c = readJSON(KEY_CHECKS, {});
    this.checks = (c && typeof c === 'object') ? c : {};
  },
  saveSettings() {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(this.settings));
  },
  saveChecks() {
    localStorage.setItem(KEY_CHECKS, JSON.stringify(this.checks));
  },
  isChecked(date, id) {
    return (this.checks[date] || []).includes(id);
  },
  setChecked(date, id, on) {
    const list = (this.checks[date] || []).filter(x => x !== id);
    if (on) list.push(id);
    if (list.length) this.checks[date] = list;
    else delete this.checks[date];
    this.saveChecks();
  },
  countInDates(dates, id) {
    return dates.filter(d => this.isChecked(d, id)).length;
  },
};

// ===================================================================
// 3. 규칙 계산
// ===================================================================
let RULES = null;

const P = {
  // 일차 = (날짜 − 시작일) + 1 + (그 날짜 이상에 해당하는 조정값 합)
  dayNumber(date) {
    const s = Store.settings;
    let n = DateUtil.diff(date, s.startDate) + 1;
    for (const a of s.adjustments) {
      if (date >= a.from) n += a.delta;
    }
    return n;
  },
  day(n) {
    return RULES.days.find(d => d.day === n);
  },
  week(w) {
    return RULES.weeks.find(x => x.week === w);
  },
  weekOfDay(n) {
    return P.day(n).week;
  },
  daysOfWeek(w) {
    return RULES.days.filter(d => d.week === w).map(d => d.day);
  },

  // 단식일: 사용자 설정(fasting_overrides) → 4주차 횟수(week4_count) → rules.json 기본값
  fastingDaysOfWeek(w) {
    const s = Store.settings;
    const ov = s.fasting_overrides[String(w)];
    if (Array.isArray(ov)) return ov.slice().sort((a, b) => a - b);
    if (w === 4 && s.week4_count) {
      const opt = RULES.fasting_settings.week4_options[String(s.week4_count)];
      if (Array.isArray(opt)) return opt.slice().sort((a, b) => a - b);
    }
    return RULES.days.filter(d => d.week === w && d.is_fasting_day).map(d => d.day);
  },
  isFasting(n) {
    return P.fastingDaysOfWeek(P.weekOfDay(n)).includes(n);
  },
  isFastingChanged(w) {
    const s = Store.settings;
    return Array.isArray(s.fasting_overrides[String(w)]) || (w === 4 && !!s.week4_count);
  },

  // 그날 끼니가 단식 여부와 맞으면 그대로, 안 맞으면(단식일을 옮겼거나
  // rules.json에서 is_fasting_day만 바꿨을 때) 주차의 normal/fasting 끼니를 씀
  meals(n) {
    const d = P.day(n);
    const fasting = P.isFasting(n);
    const hasFastMeal = Object.values(d.meals).includes('공복유지');
    if (fasting === hasFastMeal) return d.meals;
    const w = P.week(d.week);
    return (fasting ? w.fasting_day_meals : w.normal_day_meals) || d.meals;
  },

  tasks(week) {
    const off = Store.settings.optionalOff;
    return RULES.daily_tasks.filter(t =>
      (!t.from_week || week >= t.from_week) &&
      !(t.optional && off.includes(t.id)));
  },

  // 이 날짜가 속한 주(7일)의 날짜들
  weekDates(date, n) {
    const first = DateUtil.add(date, -((n - 1) % 7));
    return [0, 1, 2, 3, 4, 5, 6].map(i => DateUtil.add(first, i));
  },

  itemIds(n) {
    const meals = Object.keys(P.meals(n)).map(slot => 'meal_' + slot);
    const tasks = P.tasks(P.weekOfDay(n)).map(t => t.id);
    return meals.concat(tasks);
  },

  completion(date) {
    const n = P.dayNumber(date);
    if (n < 1 || n > 28) return null;
    const ids = P.itemIds(n);
    const done = ids.filter(id => Store.isChecked(date, id)).length;
    return { done, total: ids.length };
  },

  // special_rules의 applies 문구("1~3일차", "2주차 끝", "4주차")로 해당 날짜 찾기
  specialRules(n, week) {
    return (RULES.special_rules || []).filter(r => {
      const a = r.applies || '';
      let m = a.match(/(\d+)\s*~\s*(\d+)\s*일차/);
      if (m) return n >= +m[1] && n <= +m[2];
      m = a.match(/(\d+)\s*주차\s*끝/);
      if (m) return n === Math.max(...P.daysOfWeek(+m[1]));
      m = a.match(/(\d+)\s*주차/);
      if (m) return week === +m[1];
      m = a.match(/(\d+)\s*일차/);
      if (m) return n === +m[1];
      return false;
    });
  },
};

// ===================================================================
// 4. 화면 도우미
// ===================================================================
const $ = sel => document.querySelector(sel);

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const App = {
  view: 'day',      // 'day' | 'calendar' | 'settings'
  date: null,       // 보고 있는 날짜
  openDesc: {},     // 펼친 끼니 설명
};

function go(view, date) {
  App.view = view;
  if (date) App.date = date;
  render();
  window.scrollTo(0, 0);
}

// 모달: buttons = [{ label, cls, disabled, why, onClick }]
function openModal(title, bodyHtml, buttons) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = bodyHtml || '';
  const box = $('#modal-actions');
  box.innerHTML = '';
  for (const b of buttons) {
    const el = document.createElement('button');
    el.className = b.cls || '';
    el.disabled = !!b.disabled;
    el.innerHTML = esc(b.label) + (b.why ? `<span class="why">${esc(b.why)}</span>` : '');
    el.addEventListener('click', () => {
      if (b.onClick) b.onClick();
      else closeModal();
    });
    box.appendChild(el);
  }
  $('#modal').hidden = false;
}
function closeModal() {
  $('#modal').hidden = true;
}
function showMessage(text, title) {
  openModal(title || '안내', `<p>${esc(text)}</p>`, [{ label: '확인', cls: 'primary' }]);
}

function checkRow(id, labelHtml, extraHtml) {
  const checked = Store.isChecked(App.date, id) ? 'checked' : '';
  const domId = 'chk_' + id;
  return `<div class="check">
    <input type="checkbox" id="${esc(domId)}" data-check="${esc(id)}" ${checked}>
    <label for="${esc(domId)}">${labelHtml}</label>
    ${extraHtml || ''}
  </div>`;
}

// 규칙 문구 속 근거 표시 "(V, SW-20)", "(SW-08)" 등은 개발 참고용이라 화면에서는 뺌
//   "(카페인 주의, SW-08)" → "(카페인 주의)",  "… 된다 (V)." → "… 된다."
function clean(s) {
  const isRef = part => /SW-\d+/.test(part) || /^[ABCDNPV](\s+[\d:]+)?$/.test(part.trim());
  return String(s).replace(/\s*\(([^()]*)\)/g, (whole, inner) => {
    const parts = inner.split(',');
    if (!parts.some(isRef)) return whole;
    const kept = parts.filter(p => !isRef(p)).map(p => p.trim()).filter(Boolean);
    return kept.length ? ` (${kept.join(', ')})` : '';
  });
}
const txt = s => esc(clean(s));

function listHtml(items) {
  return `<ul class="notes">${items.map(x => `<li>${txt(x)}</li>`).join('')}</ul>`;
}

function render() {
  const main = $('#main');
  const openFolds = [...document.querySelectorAll('details[id][open]')].map(d => d.id);

  if (!Store.settings) {
    $('#tabs').hidden = true;
    $('#daynav').hidden = true;
    main.innerHTML = viewSetup();
    return;
  }

  $('#tabs').hidden = false;
  for (const b of document.querySelectorAll('#tabs button')) {
    b.classList.toggle('active', b.dataset.view === App.view);
  }
  $('#daynav').hidden = App.view !== 'day';

  if (App.view === 'calendar') main.innerHTML = viewCalendar();
  else if (App.view === 'settings') main.innerHTML = viewSettings();
  else main.innerHTML = viewDate(App.date);

  for (const id of openFolds) {
    const el = document.getElementById(id);
    if (el) el.open = true;
  }
}

// ===================================================================
// 5. 화면: 처음 설정 / 준비기 / 오늘 / 완료
// ===================================================================
function viewSetup() {
  const def = DateUtil.add(DateUtil.today(), RULES.prep_phase ? RULES.prep_phase.days_before_start : 7);
  return `<section class="card" style="margin-top:24px">
    <h2>스위치온 28일 체크리스트</h2>
    <p>
      <label for="setup-start"><b>시작일</b></label><br>
      <input type="date" id="setup-start" value="${def}">
    </p>
    <p class="hint">시작 전 1주는 준비기예요. 바로 시작해도 됩니다.</p>
    <button class="primary big" data-action="setup-start">시작하기</button>
  </section>`;
}

function headHtml(date, line) {
  const today = DateUtil.today();
  const tag = date === today ? ' <span class="badge">오늘</span>' : '';
  return `<div class="head">
    <div class="date">${esc(DateUtil.label(date))}${tag}</div>
    <div class="daynum">${line}</div>
  </div>`;
}

function viewDate(date) {
  const n = P.dayNumber(date);
  if (n < 1) return viewPrep(date, n);
  if (n > 28) return viewDone(date, n);
  return viewDay(date, n);
}

function viewDay(date, n) {
  const d = P.day(n);
  const w = P.week(d.week);
  const fasting = P.isFasting(n);
  const isToday = date === DateUtil.today();
  const fs = RULES.fasting_settings;
  const ctx = { date, n, d, w, fasting, isToday };

  let html = headHtml(date, `${n}일차 · ${d.week}주차 (${esc(d.phase)})`);

  if (fasting) {
    html += `<div class="fasting-banner">단식일 (${fs.hours_min}~${fs.hours_target}시간)
      <small>${txt(RULES.meta.fasting_rule || '')}</small></div>`;
  }

  // 진행 막대
  html += `<div class="progress"><div style="width:${(n / 28 * 100).toFixed(1)}%"></div></div>
    <div class="progress-label"><span>${esc(w.goal || '')}</span><span>${n}/28</span></div>`;

  // 완료율
  const c = P.completion(date);
  const pct = c.total ? Math.round(c.done / c.total * 100) : 0;
  html += `<section class="card"><b>${isToday ? '오늘의' : '이 날의'} 완료율</b>
    <span style="float:right"><b>${c.done}/${c.total}</b> (${pct}%)</span></section>`;

  html += adjustNoticeCards(ctx);

  // 식단
  const meals = P.meals(n);
  html += `<section class="card"><h2>식단</h2>`;
  for (const [slot, type] of Object.entries(meals)) {
    const key = date + '_' + slot;
    const isFastMeal = type === '공복유지';
    const desc = RULES.meal_types[type] || '';
    const nameHtml = isFastMeal
      ? `<span class="fast">공복유지 · 먹지 않기 성공</span>`
      : esc(type);
    const label = `<span class="meal-slot">${esc(slot)}</span>
      <button class="desc-btn" data-action="toggle-desc" data-key="${esc(key)}">${nameHtml}</button>
      ${App.openDesc[key] && desc ? `<div class="desc">${txt(desc)}</div>` : ''}`;
    html += `<div class="meal">${checkRow('meal_' + slot, label)}</div>`;
  }
  html += `<p class="hint">끼니 이름을 누르면 설명이 나와요.</p></section>`;

  // 오늘 할 일
  const weekDates = P.weekDates(date, n);
  html += `<section class="card"><h2>${isToday ? '오늘' : '이 날'} 할 일</h2>`;
  for (const t of P.tasks(d.week)) {
    let extra = '';
    if (t.weekly_target) {
      const cnt = Store.countInDates(weekDates, t.id);
      extra = `<span class="count ${cnt >= t.weekly_target ? 'done' : ''}">이번 주 ${cnt}/${t.weekly_target}</span>`;
    }
    html += checkRow(t.id, txt(t.label), extra);
  }
  html += `</section>`;

  html += fastingControls(ctx);
  html += week4Card(ctx);
  html += weekEndCard(ctx);

  // 메모
  const notes = (d.notes || []).concat(w.notes || []);
  const rules = P.specialRules(n, d.week).map(r => r.rule);
  if (notes.length || rules.length) {
    html += `<section class="card"><h2>메모</h2>${listHtml(notes)}`;
    if (rules.length) html += `<h3>참고 규칙</h3>${listHtml(rules)}`;
    html += `</section>`;
  }

  html += week1ResetCard(ctx);

  // 접는 메뉴
  const allowed = d.allowed_foods_override || w.allowed_foods_cumulative || [];
  html += `<details class="fold" id="fold-allowed"><summary>먹어도 되는 음식 (${allowed.length})</summary>${listHtml(allowed)}</details>`;
  html += `<details class="fold" id="fold-forbidden"><summary>먹으면 안 되는 음식 (${(w.forbidden || []).length})</summary>${listHtml(w.forbidden || [])}</details>`;

  return html;
}

function viewPrep(date, n) {
  const prep = RULES.prep_phase || { days_before_start: 7, tasks: [], notes: [] };
  const dday = 1 - n;                       // 1일차까지 남은 날
  const day1 = DateUtil.add(date, dday);
  let html = headHtml(date, `준비기 D-${dday}`);
  html += `<section class="card big-center">
    <div class="dday">D-${dday}</div>
    <div>1일차 시작: ${esc(DateUtil.label(day1))}</div>
  </section>`;

  if (dday <= prep.days_before_start) {
    const windowDates = [];
    for (let i = prep.days_before_start; i >= 1; i--) windowDates.push(DateUtil.add(day1, -i));
    html += `<section class="card"><h2>${esc(prep.label || '준비기')}</h2>`;
    for (const t of prep.tasks) {
      let extra = '';
      if (t.weekly_target) {
        const cnt = Store.countInDates(windowDates, t.id);
        extra = `<span class="count ${cnt >= t.weekly_target ? 'done' : ''}">준비기 ${cnt}/${t.weekly_target}</span>`;
      }
      html += checkRow(t.id, txt(t.label), extra);
    }
    html += `</section>`;
    if (prep.notes && prep.notes.length) {
      html += `<section class="card"><h2>메모</h2>${listHtml(prep.notes)}</section>`;
    }
  } else {
    html += `<p class="hint" style="text-align:center">준비기는 시작 ${prep.days_before_start}일 전부터예요.</p>`;
  }
  return html;
}

function viewDone(date, n) {
  const m = RULES.maintenance || { rules: [] };
  return headHtml(date, '28일 완료') + `
    <section class="card big-center">
      <div class="dday">🎉</div>
      <h2>28일 프로그램을 마쳤어요!</h2>
      <p class="hint">정말 수고 많으셨어요.</p>
    </section>
    <section class="card">
      <h2>유지기 안내 (${esc(m.weeks || '')})</h2>
      ${listHtml(m.rules || [])}
    </section>
    <button class="primary big" data-action="tab" data-view="calendar">달력 보기</button>`;
}

// ===================================================================
// 6. 단식일 옮기기, 4주차 횟수
// ===================================================================
const Fasting = {
  // 보고 있는 날짜(date, n)를 기준으로 같은 주의 k일차 날짜
  dateOf(ctx, k) {
    return DateUtil.add(ctx.date, k - ctx.n);
  },

  // 새 단식일 목록이 규칙에 맞는지. 맞으면 null, 아니면 이유 문구
  check(week, list) {
    const fs = RULES.fasting_settings;
    for (const k of list) {
      if ((fs.must_not_be || []).includes(k)) return `${k}일차는 단식일로 정할 수 없어요.`;
    }
    if (fs.no_consecutive_fasting_days) {
      const all = list.slice();
      for (const wk of RULES.weeks) {
        if (wk.week !== week) all.push(...P.fastingDaysOfWeek(wk.week));
      }
      all.sort((a, b) => a - b);
      for (let i = 1; i < all.length; i++) {
        if (all[i] - all[i - 1] === 1) {
          return `${all[i - 1]}일차와 ${all[i]}일차가 연이틀 단식이 돼요. 단식일 사이에는 일반 식사하는 날이 있어야 해요.`;
        }
      }
    }
    return null;
  },

  save(week, list) {
    Store.settings.fasting_overrides[String(week)] = list.slice().sort((a, b) => a - b);
    Store.saveSettings();
  },

  // 이 날(일반 날)을 단식일로: 같은 주의 아직 지나지 않은 단식일 하나를 고름
  moveHere(ctx) {
    const today = DateUtil.today();
    const week = ctx.d.week;
    const list = P.fastingDaysOfWeek(week);
    if (!list.length) return showMessage('이 주에는 단식일이 없어요.');
    const options = list.map(k => {
      const kd = Fasting.dateOf(ctx, k);
      const label = `${k}일차 ${DateUtil.short(kd)} 단식을 ${ctx.n}일차로`;
      if (kd < today) return { label, disabled: true, why: '이미 지난 날이라 옮길 수 없어요.' };
      const next = list.filter(x => x !== k).concat(ctx.n);
      const err = Fasting.check(week, next);
      if (err) return { label, disabled: true, why: err };
      return {
        label, cls: 'primary',
        onClick() { Fasting.save(week, next); closeModal(); render(); },
      };
    });
    options.push({ label: '취소' });
    openModal(`${ctx.n}일차를 단식일로 바꾸기`, '<p>같은 주의 단식일 하나를 이 날로 옮겨요.</p>', options);
  },

  // 이 단식일을 같은 주의 다른 날로
  moveAway(ctx) {
    const today = DateUtil.today();
    const week = ctx.d.week;
    const list = P.fastingDaysOfWeek(week);
    const options = P.daysOfWeek(week).filter(k => !list.includes(k)).map(k => {
      const kd = Fasting.dateOf(ctx, k);
      const label = `${k}일차 ${DateUtil.short(kd)}`;
      if (kd < today) return { label, disabled: true, why: '이미 지난 날이에요.' };
      const next = list.filter(x => x !== ctx.n).concat(k);
      const err = Fasting.check(week, next);
      if (err) return { label, disabled: true, why: err };
      return {
        label, cls: 'primary',
        onClick() { Fasting.save(week, next); closeModal(); render(); },
      };
    });
    options.push({ label: '취소' });
    openModal(`${ctx.n}일차 단식을 다른 날로 옮기기`, '<p>옮길 날을 골라 주세요.</p>', options);
  },

  pickWeek4(count) {
    Store.settings.week4_count = count;
    delete Store.settings.fasting_overrides['4'];
    Store.saveSettings();
    render();
  },
};

function dayCtx() {
  const n = P.dayNumber(App.date);
  const d = P.day(n);
  return { date: App.date, n, d, w: P.week(d.week), fasting: P.isFasting(n), isToday: App.date === DateUtil.today() };
}

function fastingControls(ctx) {
  if (!ctx.w.fasting_per_week && !P.fastingDaysOfWeek(ctx.d.week).length) return '';   // 1주차
  if (ctx.date < DateUtil.today()) return '';                                           // 지난 날짜
  const btn = ctx.fasting
    ? `<button class="big" data-action="fast-away">단식일 다른 날로 옮기기</button>`
    : `<button class="big" data-action="fast-here">이 날을 단식일로 바꾸기</button>`;
  const days = P.fastingDaysOfWeek(ctx.d.week).map(k => k + '일차').join(', ') || '없음';
  return `<section class="card"><h2>단식일 조정</h2>
    <p class="hint">이번 주 단식일: ${esc(days)}</p>${btn}</section>`;
}

function week4Card(ctx) {
  const fs = RULES.fasting_settings;
  const s = Store.settings;
  const show = ctx.n === fs.week4_choose_on_day || (ctx.d.week === 4 && !s.week4_count);
  if (!show) return '';
  const current = s.week4_count;
  const counts = Object.keys(fs.week4_options).map(Number).sort((a, b) => a - b);
  const buttons = counts.map(c => {
    const isDefault = c === fs.week4_default;
    const active = current === c ? 'active' : '';
    return `<button class="${active}" data-action="week4-pick" data-count="${c}">${c}회${isDefault ? ' (기본)' : ''}</button>`;
  }).join('');
  const status = current
    ? `${current}회를 골랐어요: ${P.fastingDaysOfWeek(4).map(k => k + '일차').join(', ')}`
    : `아직 고르지 않았어요. 고르기 전에는 기본 ${fs.week4_default}회로 보여요.`;
  return `<section class="card highlight"><h2>4주차 단식 횟수</h2>
    ${listHtml(fs.week4_guide || [])}
    <p class="hint">${esc(status)}</p>
    <div class="row-buttons">${buttons}</div></section>`;
}

// ===================================================================
// 7. 조정 (4일차 건너뛰기, 주차 반복, 준비기로 돌아가기)
// ===================================================================
const Adjust = {
  // 조정값 추가: from 날짜 이상인 모든 날에 delta를 더함
  add(from, delta, reason) {
    const list = Store.settings.adjustments;
    if (list.some(a => a.from === from && a.reason === reason)) {
      showMessage('이미 같은 조정을 했어요. 되돌리려면 설정 화면의 조정 기록을 보세요.');
      return false;
    }
    list.push({ from, delta, reason });
    list.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
    Store.saveSettings();
    return true;
  },
  remove(index) {
    Store.settings.adjustments.splice(index, 1);
    Store.saveSettings();
  },

  skipToDay4(ctx) {
    const delta = 4 - ctx.n;
    openModal('4일차로 넘어가기', `<p>오늘(${esc(DateUtil.short(ctx.date))})부터 4일차 식단으로 바꿔요. 설정 화면에서 되돌릴 수 있어요.</p>`, [
      { label: '4일차로 넘어가기', cls: 'primary', onClick() {
        closeModal();
        if (Adjust.add(ctx.date, delta, '4일차로 건너뛰기')) render();
      } },
      { label: '취소' },
    ]);
  },

  repeatWeek(ctx) {
    const from = DateUtil.add(ctx.date, 1);
    const reason = `${ctx.d.week}주차 반복`;
    openModal(`${ctx.d.week}주차 한 번 더 하기`, `<p>${esc(DateUtil.short(from))}부터 ${ctx.n - 6}일차로 돌아가 ${ctx.d.week}주차를 다시 해요. 설정 화면에서 되돌릴 수 있어요.</p>`, [
      { label: '한 번 더 하기', cls: 'primary', onClick() {
        closeModal();
        if (Adjust.add(from, -7, reason)) render();
      } },
      { label: '취소' },
    ]);
  },

  backToPrep() {
    const days = RULES.prep_phase ? RULES.prep_phase.days_before_start : 7;
    const newStart = DateUtil.add(DateUtil.today(), days);
    openModal('준비기로 돌아갈까요?', `<p>시작일을 ${esc(DateUtil.label(newStart))}로 바꿔요. 체크 기록은 남아요.</p>`, [
      { label: '네, 돌아갈래요', cls: 'warn', onClick() {
        openModal('정말 돌아갈까요?', '<p>지금까지의 일차 진행이 처음부터 다시 시작돼요. 4일차 건너뛰기·주차 반복 같은 조정 기록은 지워져요.</p>', [
          { label: '준비기로 돌아가기', cls: 'warn', onClick() {
            Store.settings.startDate = newStart;
            Store.settings.adjustments = [];
            Store.saveSettings();
            closeModal();
            go('day', DateUtil.today());
          } },
          { label: '취소' },
        ]);
      } },
      { label: '취소' },
    ]);
  },
};

// 1~3일차: 4일차로 건너뛰기 (오늘 화면에서만)
function adjustNoticeCards(ctx) {
  if (ctx.n > 3) return '';
  const btn = ctx.isToday
    ? `<button class="big" data-action="skip4">4일차로 넘어가기</button>`
    : `<p class="hint">이 버튼은 오늘 날짜 화면에서 누를 수 있어요.</p>`;
  return `<section class="card notice">
    <p>힘들거나 두통·무력감이 심하면 4일차 식단으로 넘어가도 돼요. 처음부터 4일차로 시작해도 됩니다.</p>
    ${btn}</section>`;
}

// 주차 마지막 날(14일차, 21일차): 확인 문구 + 한 번 더 하기
function weekEndCard(ctx) {
  const lastDay = Math.max(...P.daysOfWeek(ctx.d.week));
  if (ctx.n !== lastDay || !ctx.w.end_of_week_check) return '';
  const canRepeat = DateUtil.add(ctx.date, 1) >= DateUtil.today();
  const btn = canRepeat
    ? `<button class="big" data-action="repeat-week">다음 주에 이 주차 한 번 더 하기</button>`
    : '';
  return `<section class="card notice"><h2>${ctx.d.week}주차 마무리 확인</h2>
    <p>${txt(ctx.w.end_of_week_check)}</p>${btn}</section>`;
}

// 1주차: 준비기로 돌아가기
function week1ResetCard(ctx) {
  if (ctx.d.week !== 1) return '';
  return `<section class="card">
    <p>금기 음식을 먹었다면 준비기로 돌아가요.</p>
    <button class="warn big" data-action="back-to-prep">준비기로 돌아가기</button></section>`;
}

// ===================================================================
// 8. 달력
// ===================================================================
// 일차 → 날짜. 주차를 반복했으면 같은 일차가 여러 날짜에 나오므로 가장 최근 것을 씀
function datesByDay() {
  const map = {};
  const count = {};
  const s = Store.settings;
  const extra = s.adjustments.reduce((sum, a) => sum + Math.abs(a.delta), 0);
  const from = DateUtil.add(s.startDate, -extra - 7);
  const total = 28 + extra * 2 + 14;
  for (let i = 0; i < total; i++) {
    const d = DateUtil.add(from, i);
    const n = P.dayNumber(d);
    if (n >= 1 && n <= 28) {
      map[n] = d;
      count[n] = (count[n] || 0) + 1;
    }
  }
  return { map, count };
}

function viewCalendar() {
  const today = DateUtil.today();
  const { map, count } = datesByDay();
  let html = headHtml(today, '28일 달력');
  for (const wk of RULES.weeks) {
    html += `<div class="cal-week-label">${wk.week}주차 · ${esc(wk.phase)}</div><div class="cal-grid">`;
    for (const n of P.daysOfWeek(wk.week)) {
      const date = map[n];
      const fasting = P.isFasting(n);
      if (!date) {
        html += `<button class="cal-cell" disabled><span class="n">${n}</span><span class="d">건너뜀</span></button>`;
        continue;
      }
      const cls = ['cal-cell'];
      if (fasting) cls.push('fasting');
      if (date === today) cls.push('today');
      if (date <= today) {
        const c = P.completion(date);
        cls.push(c.done === 0 ? 'c-zero' : c.done >= c.total ? 'c-full' : 'c-part');
      }
      html += `<button class="${cls.join(' ')}" data-action="open-date" data-date="${date}">
        <span class="n">${n}</span>
        <span class="d">${esc(DateUtil.short(date).replace(/\(.\)/, ''))}${count[n] > 1 ? ' ×' + count[n] : ''}</span>
        ${fasting ? '<span class="f">단식</span>' : ''}
      </button>`;
    }
    html += `</div>`;
  }
  html += `<div class="cal-legend">
    <span style="--sw:#ffebee">0%</span>
    <span style="--sw:#fff59d">일부</span>
    <span style="--sw:#a5d6a7">100%</span>
    <span style="--sw:#fff">아직 안 온 날</span>
  </div>
  <p class="hint">주황 테두리는 단식일, 초록 테두리는 오늘이에요. ×2는 주차를 반복해서 두 번 지나는 날이에요(최근 날짜를 보여 줘요).</p>`;
  return html;
}

// ===================================================================
// 9. 설정
// ===================================================================
function viewSettings() {
  const s = Store.settings;
  const fs = RULES.fasting_settings;
  let html = headHtml(DateUtil.today(), '설정');

  // 시작일
  html += `<section class="card"><h2>시작일</h2>
    <p><input type="date" id="set-start" value="${esc(s.startDate)}"></p>
    <button class="primary" data-action="save-start">시작일 저장</button>
    <p class="hint">체크 기록은 날짜 기준으로 저장되어 있어 시작일을 바꿔도 지워지지 않아요.</p></section>`;

  // 선택 항목
  const optional = RULES.daily_tasks.filter(t => t.optional);
  if (optional.length) {
    html += `<section class="card"><h2>선택 항목</h2>`;
    for (const t of optional) {
      const on = !s.optionalOff.includes(t.id);
      html += `<div class="check">
        <input type="checkbox" id="opt_${esc(t.id)}" data-change="toggle-optional" data-id="${esc(t.id)}" ${on ? 'checked' : ''}>
        <label for="opt_${esc(t.id)}">${esc(t.label)}</label></div>`;
    }
    html += `<p class="hint">끄면 할 일 목록과 완료율에서 빠져요.</p></section>`;
  }

  // 단식일 설정
  html += `<section class="card"><h2>단식일 설정</h2>`;
  for (const wk of RULES.weeks) {
    if (!wk.fasting_per_week && !P.fastingDaysOfWeek(wk.week).length) continue;
    const days = P.fastingDaysOfWeek(wk.week).map(k => k + '일차').join(', ') || '없음';
    const changed = Array.isArray(s.fasting_overrides[String(wk.week)]);
    html += `<div class="setting-line"><div class="grow"><b>${wk.week}주차</b>: ${esc(days)}
      ${changed ? '<span class="badge">바꿈</span>' : ''}</div>
      ${changed ? `<button data-action="reset-fasting" data-week="${wk.week}">기본값으로</button>` : ''}</div>`;
  }
  const counts = Object.keys(fs.week4_options).map(Number).sort((a, b) => a - b);
  html += `<h3>4주차 단식 횟수: ${s.week4_count ? s.week4_count + '회' : `아직 안 고름 (기본 ${fs.week4_default}회)`}</h3>
    <div class="row-buttons">
      ${counts.map(c => `<button class="${s.week4_count === c ? 'active' : ''}" data-action="week4-pick" data-count="${c}">${c}회</button>`).join('')}
    </div>
    ${s.week4_count ? '<div class="row-buttons"><button data-action="week4-reset">다시 고르기 (고르기 전으로)</button></div>' : ''}
    </section>`;

  // 조정 기록
  html += `<section class="card"><h2>조정 기록</h2>`;
  if (!s.adjustments.length) {
    html += `<p class="hint">없음</p>`;
  } else {
    s.adjustments.forEach((a, i) => {
      html += `<div class="setting-line"><div class="grow">${esc(DateUtil.short(a.from))}부터 · ${esc(a.reason)}
        <span class="hint">(${a.delta > 0 ? '+' : ''}${a.delta}일)</span></div>
        <button data-action="undo-adjust" data-index="${i}">되돌리기</button></div>`;
    });
  }
  html += `</section>`;

  // 백업
  html += `<section class="card"><h2>백업</h2>
    <p class="hint">기록은 이 기기의 브라우저에만 저장돼요. 다른 기기로 옮기거나 보관하려면 내보내기 파일을 쓰세요.</p>
    <div class="row-buttons">
      <button data-action="export">기록 내보내기</button>
      <button data-action="import">기록 불러오기</button>
    </div>
    <input type="file" id="import-file" accept="application/json,.json" data-change="import-file" hidden>
  </section>`;

  html += `<section class="card"><h2>초기화</h2>
    <button class="warn big" data-action="clear-all">모든 기록 지우기</button></section>`;

  html += `<p class="hint" style="padding:0 4px">규칙 데이터: ${esc(RULES.meta.version || '')}</p>`;
  return html;
}

const Settings = {
  saveStart() {
    const v = $('#set-start').value;
    if (!DateUtil.isValid(v)) return showMessage('날짜를 골라 주세요.');
    if (v === Store.settings.startDate) return showMessage('지금 시작일과 같아요.');
    const hasAdj = Store.settings.adjustments.length > 0;
    openModal('시작일을 바꿀까요?',
      `<p>${esc(DateUtil.label(v))}로 바꾸면 모든 날짜의 일차가 다시 계산돼요. 체크 기록은 날짜 기준이라 지워지지 않아요.</p>
       ${hasAdj ? '<p><b>4일차 건너뛰기·주차 반복 같은 조정 기록은 지워져요.</b></p>' : ''}`, [
        { label: '바꾸기', cls: 'primary', onClick() {
          Store.settings.startDate = v;
          Store.settings.adjustments = [];
          Store.saveSettings();
          closeModal();
          render();
        } },
        { label: '취소' },
      ]);
  },

  exportData() {
    const data = {
      app: 'switchon',
      version: 1,
      exportedAt: DateUtil.today(),
      settings: Store.settings,
      checks: Store.checks,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `switchon-backup-${DateUtil.today()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  importFile(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      let data;
      try {
        data = JSON.parse(reader.result);
      } catch (e) {
        return showMessage('JSON 파일을 읽지 못했어요.');
      }
      if (!data || data.app !== 'switchon' || !data.settings || !DateUtil.isValid(data.settings.startDate) || typeof data.checks !== 'object') {
        return showMessage('스위치온 백업 파일이 아니에요.');
      }
      const days = Object.keys(data.checks || {}).length;
      openModal('기록을 불러올까요?',
        `<p>${esc(data.exportedAt || '')}에 내보낸 기록(체크한 날 ${days}일)으로 지금 기록을 <b>바꿔요</b>.</p>`, [
          { label: '불러오기', cls: 'primary', onClick() {
            Store.settings = normalizeSettings(data.settings);
            Store.checks = data.checks || {};
            Store.saveSettings();
            Store.saveChecks();
            closeModal();
            showMessage('기록을 불러왔어요.');
            render();
          } },
          { label: '취소' },
        ]);
    };
    reader.readAsText(file);
  },

  clearAll() {
    openModal('모든 기록을 지울까요?', '<p>시작일, 체크 기록, 단식일 설정이 모두 지워져요.</p>', [
      { label: '지우기', cls: 'warn', onClick() {
        openModal('정말 지울까요?', '<p>되돌릴 수 없어요. 필요하면 먼저 [기록 내보내기]로 백업하세요.</p>', [
          { label: '모두 지우기', cls: 'warn', onClick() {
            localStorage.removeItem(KEY_SETTINGS);
            localStorage.removeItem(KEY_CHECKS);
            Store.load();
            closeModal();
            go('day', DateUtil.today());
          } },
          { label: '취소' },
        ]);
      } },
      { label: '취소' },
    ]);
  },
};

// ===================================================================
// 10. 버튼 동작 연결, 시작
// ===================================================================
const Actions = {
  'setup-start'() {
    const v = $('#setup-start').value;
    if (!DateUtil.isValid(v)) return showMessage('시작일을 골라 주세요.');
    Store.settings = normalizeSettings({ startDate: v });
    Store.saveSettings();
    go('day', DateUtil.today());
  },
  tab(el) {
    go(el.dataset.view, el.dataset.view === 'day' && !App.date ? DateUtil.today() : null);
  },
  prev() { go('day', DateUtil.add(App.date, -1)); },
  next() { go('day', DateUtil.add(App.date, 1)); },
  today() { go('day', DateUtil.today()); },
  'fast-here'() { Fasting.moveHere(dayCtx()); },
  'fast-away'() { Fasting.moveAway(dayCtx()); },
  'week4-pick'(el) { Fasting.pickWeek4(Number(el.dataset.count)); },
  'open-date'(el) { go('day', el.dataset.date); },
  'save-start'() { Settings.saveStart(); },
  'toggle-optional'(el) {
    const s = Store.settings;
    s.optionalOff = s.optionalOff.filter(x => x !== el.dataset.id);
    if (!el.checked) s.optionalOff.push(el.dataset.id);
    Store.saveSettings();
  },
  'reset-fasting'(el) {
    delete Store.settings.fasting_overrides[el.dataset.week];
    Store.saveSettings();
    render();
  },
  'week4-reset'() {
    Store.settings.week4_count = null;
    delete Store.settings.fasting_overrides['4'];
    Store.saveSettings();
    render();
  },
  'undo-adjust'(el) {
    const a = Store.settings.adjustments[Number(el.dataset.index)];
    if (!a) return;
    openModal('조정을 되돌릴까요?', `<p>${esc(DateUtil.short(a.from))}부터 · ${esc(a.reason)}</p>`, [
      { label: '되돌리기', cls: 'primary', onClick() { Adjust.remove(Number(el.dataset.index)); closeModal(); render(); } },
      { label: '취소' },
    ]);
  },
  export() { Settings.exportData(); },
  import() { $('#import-file').click(); },
  'import-file'(el) { Settings.importFile(el); },
  'clear-all'() { Settings.clearAll(); },
  skip4() { Adjust.skipToDay4(dayCtx()); },
  'repeat-week'() { Adjust.repeatWeek(dayCtx()); },
  'back-to-prep'() { Adjust.backToPrep(); },
  'toggle-desc'(el) {
    const k = el.dataset.key;
    App.openDesc[k] = !App.openDesc[k];
    render();
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = Actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el);
  }
});

document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset && el.dataset.check) {
    Store.setChecked(App.date, el.dataset.check, el.checked);
    render();
    return;
  }
  const fn = el.dataset && Actions[el.dataset.change];
  if (fn) fn(el);
});

$('#modal').addEventListener('click', e => {
  if (e.target.id === 'modal') closeModal();
});

async function start() {
  try {
    const res = await fetch('rules.json', { cache: 'no-cache' });
    RULES = await res.json();
  } catch (e) {
    $('#main').innerHTML = `<section class="card notice">
      <b>rules.json을 불러오지 못했어요.</b>
      <p>파일을 더블클릭해서 열면 이렇게 돼요. 로컬 서버나 GitHub Pages 주소로 열어 주세요.</p></section>`;
    return;
  }
  $('#disclaimer').textContent = RULES.meta.disclaimer || '';
  Store.load();
  App.date = DateUtil.today();
  render();

  // 날짜가 바뀐 뒤 앱으로 돌아오면 '오늘'을 새로 계산
  let lastToday = DateUtil.today();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const t = DateUtil.today();
    if (t !== lastToday) {
      if (App.date === lastToday) App.date = t;
      lastToday = t;
      render();
    }
  });
}

// 홈 화면 추가·오프라인 사용 (http/https로 열었을 때만)
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

start();

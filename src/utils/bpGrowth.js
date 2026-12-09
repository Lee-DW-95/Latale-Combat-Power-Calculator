/**
 * 전투력 성장 기록 — 날짜별 BP 추이.
 *
 * 로그인: 서버 변경 이력(character_history)을 최신 → 과거로 거슬러 올라가며 stats 를 되돌려
 *   각 저장 시점의 stats 를 복원하고 BP 를 계산한다. (이력에는 BP 가 없고 바뀐 값의 [전, 후]만 있다)
 * 비로그인: 저장될 때마다 브라우저(localStorage)에 날짜별 BP 를 남긴다.
 */

import { calculateBattlePower } from './battlePower.js';

/** 로컬 시간 기준 날짜 키 (YYYY-MM-DD) */
export function dayKey(t) {
  const d = new Date(t);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function safeBP(stats) {
  try {
    return calculateBattlePower(stats || {});
  } catch {
    return 0;
  }
}

/** 서버 created_at — 시간대 표기가 없으면 UTC 로 읽는다 (SQLite 는 tz 를 버리고 저장한다) */
function parseServerTime(s) {
  if (!s) return NaN;
  const str = String(s);
  const hasTz = /[zZ]|[+-]\d\d:?\d\d$/.test(str);
  return new Date(hasTz ? str : `${str.replace(' ', 'T')}Z`).getTime();
}

/**
 * 서버 이력 → 저장 시점별 BP.
 * @param {object} currentStats  서버에 저장된 현재 stats (이력의 가장 최신 상태)
 * @param {Array} history        GET /characters/{id}/history 응답 (최신순)
 * @returns {Array<{t:number, bp:number}>} 오래된 순
 */
export function pointsFromHistory(currentStats, history) {
  let state = { ...(currentStats || {}) };
  const points = [];
  for (const h of Array.isArray(history) ? history : []) {
    const t = parseServerTime(h.created_at);
    if (!Number.isFinite(t)) continue;
    const ch = h.changes || {};
    if (h.action === 'create') {
      // 생성 시점 스냅샷 — 여기서 더 거슬러 올라갈 것이 없다
      if (ch.stats && typeof ch.stats === 'object') points.push({ t, bp: safeBP(ch.stats) });
      break;
    }
    if (h.action !== 'update') continue;
    // 이 기록 직후의 상태 = 지금 들고 있는 state
    const touchesStats = Object.keys(ch).some((k) => k === 'stats' || k.startsWith('stats.'));
    if (!touchesStats) continue;
    points.push({ t, bp: safeBP(state) });
    // 이 기록 이전 상태로 되돌린다
    for (const [path, pair] of Object.entries(ch)) {
      if (!Array.isArray(pair)) continue;
      const before = pair[0];
      if (path === 'stats') {
        state = before && typeof before === 'object' ? { ...before } : {};
      } else if (path.startsWith('stats.')) {
        const key = path.slice('stats.'.length);
        if (key.includes('.')) continue; // stats 는 평평한 객체 — 더 깊은 경로는 없다
        if (before === null || before === undefined) delete state[key];
        else state[key] = before;
      }
    }
  }
  return points.reverse();
}

/**
 * 같은 날의 여러 기록은 그날 마지막 값 하나로 줄인다.
 * @param {Array<{t:number, bp:number}>} points 오래된 순
 */
export function dailySeries(points) {
  const byDay = new Map();
  for (const p of points) {
    if (!(p.bp > 0)) continue;
    byDay.set(dayKey(p.t), p); // 오래된 순이므로 뒤에 온 값이 그날의 마지막
  }
  return [...byDay.entries()].map(([day, p]) => ({ day, t: p.t, bp: p.bp }));
}

// ── 비로그인 — 브라우저 기록 ──
const LOCAL_KEY = 'latale.bpLog.v1';
const LOCAL_MAX_DAYS = 365;

function readLocal() {
  try {
    const o = JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}');
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}

/** 캐릭터 id 의 브라우저 기록 (오래된 순 [{t, bp}]) */
export function readLocalLog(characterId) {
  const arr = readLocal()[characterId];
  return Array.isArray(arr) ? arr.filter((p) => p && Number.isFinite(p.t) && p.bp > 0) : [];
}

/** 오늘 값으로 기록 — 같은 날이면 덮어쓴다 */
export function recordLocalBP(characterId, bp, t = Date.now()) {
  if (!characterId || !(bp > 0)) return;
  try {
    const all = readLocal();
    const arr = Array.isArray(all[characterId]) ? all[characterId] : [];
    const today = dayKey(t);
    const last = arr[arr.length - 1];
    if (last && dayKey(last.t) === today) {
      if (last.bp === bp) return;
      arr[arr.length - 1] = { t, bp };
    } else {
      arr.push({ t, bp });
    }
    all[characterId] = arr.slice(-LOCAL_MAX_DAYS);
    localStorage.setItem(LOCAL_KEY, JSON.stringify(all));
  } catch {
    /* 저장 불가 — 기록 생략 */
  }
}

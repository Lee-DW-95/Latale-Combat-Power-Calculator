/**
 * 두 스탯 묶음의 차이 — T창 재캡처 변화 요약과 캐릭터 비교가 같이 쓴다.
 */

import { calculateBattlePower, getStatLabel } from './battlePower.js';
import { STAT_FIELD_DEFS, BASE_FIELD_DEFS } from '../data/statLabels.js';

/** 비교 대상 칸 — T창 표시값 + 추가 세부정보 기본값 */
const DIFF_FIELDS = [
  ...STAT_FIELD_DEFS.map((d) => ({ key: d.key, group: 'main' })),
  ...BASE_FIELD_DEFS.map((d) => ({ key: d.key, group: 'base', label: d.label })),
];

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * @param {object} a  기준 스탯 (이전 / 왼쪽 캐릭터)
 * @param {object} b  비교 스탯 (이후 / 오른쪽 캐릭터)
 * @param {{ onlyChanged?: boolean, type?: string }} [opts]
 * @returns {{ bpA:number, bpB:number, bpDiff:number, bpDiffPct:number,
 *            rows:Array<{key:string, label:string, group:string, a:number, b:number, diff:number}> }}
 */
export function diffStats(a, b, opts = {}) {
  const { onlyChanged = true } = opts;
  const type = opts.type || b?.type || a?.type || 'P';
  const bpA = calculateBattlePower(a || {});
  const bpB = calculateBattlePower(b || {});
  const rows = [];
  for (const f of DIFF_FIELDS) {
    const va = num(a?.[f.key]);
    const vb = num(b?.[f.key]);
    const diff = vb - va;
    // 입력 오차 수준(소수 6자리 아래)은 같은 값으로 본다
    if (onlyChanged && Math.abs(diff) < 1e-6) continue;
    rows.push({
      key: f.key,
      label: f.label || getStatLabel(type, f.key),
      group: f.group,
      a: va,
      b: vb,
      diff,
    });
  }
  const bpDiff = bpB - bpA;
  return { bpA, bpB, bpDiff, bpDiffPct: bpA > 0 ? (bpDiff / bpA) * 100 : 0, rows };
}

/** 표시용 숫자 — 정수면 콤마, 소수면 둘째 자리까지 */
export function fmtStat(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v)
    ? v.toLocaleString('ko-KR')
    : v.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
}

/** 부호 붙인 차이 */
export function fmtSigned(n) {
  const v = Number(n) || 0;
  return (v > 0 ? '+' : '') + fmtStat(v);
}

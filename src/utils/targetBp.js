/**
 * 목표 전투력 역산 — "목표 BP 까지 스탯 하나만 올린다면 얼마가 필요한가".
 *
 * 효율 분석(+1 단위 ΔBP)의 반대 방향이다. 스탯마다 단독으로 옵션을 키워 가며
 * 목표 ΔBP 에 닿는 양을 공용 솔버(solveEquivalentAmount)로 찾는다.
 * 옵션 단위는 효율 분석과 같다 (statEquivalence.NATURAL_UNIT / bpWithOption).
 */

import { calculateBattlePower, solveEquivalentAmount } from './battlePower.js';
import { bpWithOption, NATURAL_UNIT } from './statEquivalence.js';

/** 역산 대상 스탯 — 효율 분석 표와 같은 목록 (관통은 전투력 99 고정이라 제외) */
export const TARGET_STAT_KEYS = Object.freeze([
  '주스탯', '공격력', '고댐', '크댐', '최소뎀', '최대뎀',
  '일몬추', '보몬추', '일몬지', '보몬지', '근마효율',
]);

/**
 * 옵션 표시 단위
 *   'pct'  : 누적 % 옵션 (+N%)
 *   'raw'  : 가산값 (+N, 기본값에 더해진 뒤 누적%가 곱해짐)
 *   'pp'   : 표시값에 그대로 더하는 % (지배력·근마효율)
 */
export function targetUnit(statKey) {
  if (NATURAL_UNIT[statKey] === 'pct') return 'pct';
  if (statKey === '크댐' || statKey === '최소뎀' || statKey === '최대뎀') return 'raw';
  return 'pp';
}

/**
 * @param {object} stats     현재 캐릭터 스탯
 * @param {number} targetBP  목표 전투력 (평균 BP 기준)
 * @returns {{ baseBP:number, gap:number, rows:Array<{key:string, unit:string,
 *            amount:number|null, reachable:boolean, approx:boolean}> } | null}
 *   목표가 현재 이하이거나 스탯이 비어 있으면 null.
 */
export function solveTargetBp(stats, targetBP) {
  const baseBP = calculateBattlePower(stats);
  const target = Number(targetBP);
  if (!(baseBP > 0) || !Number.isFinite(target) || target <= baseBP) return null;
  const gap = target - baseBP;

  const rows = TARGET_STAT_KEYS.map((key) => {
    const r = solveEquivalentAmount((amt) => bpWithOption(stats, key, amt) - baseBP, gap);
    if (!r.reachable) {
      return { key, unit: targetUnit(key), amount: null, reachable: false, approx: false };
    }
    return {
      key,
      unit: targetUnit(key),
      amount: r.amount,
      reachable: true,
      approx: !!(r.approx || r.coarse),
    };
  });

  return { baseBP, gap, rows };
}

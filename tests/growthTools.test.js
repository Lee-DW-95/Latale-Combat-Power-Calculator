// 성장 기록·목표 역산·스탯 비교·옵션 0 환산 — 알파 준비 기능들의 계산부.
import assert from 'node:assert/strict';
import { calculateBattlePower, equipDelta } from '../src/utils/battlePower.js';
import { bpWithOption } from '../src/utils/statEquivalence.js';
import { createSampleStats } from '../src/data/sampleStats.js';
import { solveTargetBp, TARGET_STAT_KEYS } from '../src/utils/targetBp.js';
import { diffStats } from '../src/utils/statDiff.js';
import { dailySeries, pointsFromHistory } from '../src/utils/bpGrowth.js';

let n = 0;
const t = (name, fn) => {
  try {
    fn();
    n++;
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
};

const S = createSampleStats();
const BP = calculateBattlePower(S);

t('옵션이 없으면 equipDelta 는 정확히 0 (부동소수점 오차로 BP 가 깎이지 않음)', () => {
  const d = equipDelta(S, {});
  for (const [k, v] of Object.entries(d)) assert.equal(v, 0, k);
  const s2 = { ...S };
  for (const [k, v] of Object.entries(d)) s2[k] = (Number(S[k]) || 0) + v;
  assert.equal(calculateBattlePower(s2), BP);
});

t('효율 +1 옵션은 모두 BP 를 올린다 (최소·최대뎀 포함)', () => {
  for (const k of ['주스탯', '공격력', '크댐', '최소뎀', '최대뎀', '고댐']) {
    assert.ok(bpWithOption(S, k, 1) > BP, k);
  }
});

t('목표 역산 — 현재 이하 목표는 null', () => {
  assert.equal(solveTargetBp(S, BP), null);
  assert.equal(solveTargetBp(S, BP - 1000), null);
  assert.equal(solveTargetBp({}, 1e9), null);
});

t('목표 역산 — 구한 양을 적용하면 목표에 닿는다', () => {
  const target = Math.ceil(BP * 1.03);
  const r = solveTargetBp(S, target);
  assert.equal(r.rows.length, TARGET_STAT_KEYS.length);
  for (const row of r.rows) {
    if (!row.reachable || row.approx) continue;
    const got = bpWithOption(S, row.key, row.amount);
    // 1 BP 단위 floor 오차 + 이분법 허용 오차
    assert.ok(Math.abs(got - target) <= Math.max(2, (target - BP) * 0.005), `${row.key}: ${got} vs ${target}`);
  }
});

t('스탯 비교 — 바뀐 칸만, 전투력 차이 포함', () => {
  const b = { ...S, 크댐: S.크댐 + 100 };
  const d = diffStats(S, b);
  assert.deepEqual(d.rows.map((r) => r.key), ['크댐']);
  assert.equal(d.rows[0].diff, 100);
  assert.equal(d.bpDiff, calculateBattlePower(b) - BP);
  assert.ok(diffStats(S, b, { onlyChanged: false }).rows.length > 1);
});

t('성장 기록 — 이력을 거꾸로 되돌려 시점별 BP 복원', () => {
  const s1 = { ...S, 크댐: S.크댐 - 200 }; // 생성 시점
  const s2 = { ...S, 크댐: S.크댐 - 100 }; // 1차 수정 후
  const s3 = { ...S }; // 현재
  const history = [ // 최신순
    { action: 'update', created_at: '2026-12-03T10:00:00', changes: { 'stats.크댐': [s2.크댐, s3.크댐] } },
    { action: 'update', created_at: '2026-12-02T10:00:00', changes: { relics: [{}, { a: 1 }] } }, // stats 무관 → 건너뜀
    { action: 'update', created_at: '2026-12-01T10:00:00', changes: { 'stats.크댐': [s1.크댐, s2.크댐] } },
    { action: 'create', created_at: '2026-11-30T10:00:00', changes: { stats: s1 } },
  ];
  const pts = pointsFromHistory(s3, history);
  assert.deepEqual(pts.map((p) => p.bp), [
    calculateBattlePower(s1),
    calculateBattlePower(s2),
    calculateBattlePower(s3),
  ]);
  assert.ok(pts[0].t < pts[1].t && pts[1].t < pts[2].t);
});

t('성장 기록 — 이전에 없던 칸은 되돌릴 때 지운다', () => {
  const cur = { ...S, 실측전투력: 123 };
  const pts = pointsFromHistory(cur, [
    { action: 'update', created_at: '2026-12-01T00:00:00', changes: { 'stats.실측전투력': [null, 123] } },
  ]);
  assert.equal(pts.length, 1);
});

t('같은 날 기록은 마지막 값 하나로', () => {
  const d0 = new Date(2026, 11, 1, 9).getTime();
  const d1 = new Date(2026, 11, 1, 21).getTime();
  const d2 = new Date(2026, 11, 2, 9).getTime();
  const s = dailySeries([{ t: d0, bp: 1 }, { t: d1, bp: 2 }, { t: d2, bp: 3 }]);
  assert.deepEqual(s.map((p) => p.bp), [2, 3]);
});

console.log(`✓ 성장 기록·목표 역산·스탯 비교 전부 통과 (${n})`);

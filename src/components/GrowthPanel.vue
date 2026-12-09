<script setup>
// 전투력 성장 기록 — 활성 캐릭터의 날짜별 BP 추이 그래프.
//   로그인: 서버 변경 이력을 되돌려 저장 시점별 BP 를 복원 (utils/bpGrowth.js)
//   비로그인: 저장될 때마다 이 브라우저에 날짜별 BP 를 남긴다
//   마지막 점은 항상 "지금 화면" 값이다 (아직 저장 전인 변경도 보이게).
import { computed, ref, watch } from 'vue';
import { api } from '../api/client.js';
import { useAuth } from '../composables/useAuth.js';
import { calculateBattlePower } from '../utils/battlePower.js';
import { dailySeries, dayKey, pointsFromHistory, readLocalLog, recordLocalBP } from '../utils/bpGrowth.js';
import { fmtRound as fmt } from '../utils/format.js';

const props = defineProps({
  character: { type: Object, default: null }, // 활성 캐릭터 (저장본)
  currentStats: { type: Object, required: true }, // 지금 화면의 스탯
});

const { isLoggedIn } = useAuth();

const serverPoints = ref([]);
const localTick = ref(0); // 브라우저 기록 갱신 신호
const loading = ref(false);
const loadError = ref('');

async function loadServer(c) {
  serverPoints.value = [];
  loadError.value = '';
  if (!c || typeof c.id !== 'number') return;
  loading.value = true;
  try {
    const hist = await api.characterHistory(c.id);
    // 응답이 오는 사이 다른 캐릭터로 바뀌었으면 버린다
    if (props.character?.id !== c.id) return;
    serverPoints.value = pointsFromHistory(c.stats, hist);
  } catch (err) {
    loadError.value = err?.message || '기록을 불러오지 못했습니다';
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.character?.id, isLoggedIn.value],
  () => {
    if (isLoggedIn.value) loadServer(props.character);
    else serverPoints.value = [];
  },
  { immediate: true },
);

// 비로그인 — 저장본 stats 가 바뀔 때(자동 저장 포함) 오늘 값으로 기록
watch(
  () => [props.character?.id, props.character?.stats],
  () => {
    const c = props.character;
    if (isLoggedIn.value || !c) return;
    recordLocalBP(c.id, calculateBattlePower(c.stats || {}));
    localTick.value += 1;
  },
  { immediate: true, deep: true },
);

const nowBP = computed(() => calculateBattlePower(props.currentStats || {}));

const series = computed(() => {
  if (!props.character) return [];
  void localTick.value;
  const base = isLoggedIn.value ? serverPoints.value : readLocalLog(props.character.id);
  const now = Date.now();
  // 오늘 값은 지금 화면 값으로 대체
  const pts = [...base.filter((p) => dayKey(p.t) !== dayKey(now))];
  if (nowBP.value > 0) pts.push({ t: now, bp: nowBP.value });
  return dailySeries(pts);
});

const first = computed(() => series.value[0] || null);
const last = computed(() => series.value[series.value.length - 1] || null);
const totalDiff = computed(() => (first.value && last.value ? last.value.bp - first.value.bp : 0));
const totalPct = computed(() => (first.value?.bp > 0 ? (totalDiff.value / first.value.bp) * 100 : 0));

// 최근 30일 변화 — 30일 전 이전의 마지막 값과 비교
const recent = computed(() => {
  const s = series.value;
  if (s.length < 2 || !last.value) return null;
  const cutoff = Date.now() - 30 * 86400000;
  const before = [...s].reverse().find((p) => p.t <= cutoff) || s[0];
  if (before === last.value) return null;
  return last.value.bp - before.bp;
});

// ── SVG 꺾은선 ──
const W = 280;
const H = 96;
const PAD = 6;
const chart = computed(() => {
  const s = series.value;
  if (s.length < 2) return null;
  const t0 = s[0].t;
  const t1 = s[s.length - 1].t;
  const bps = s.map((p) => p.bp);
  let lo = Math.min(...bps);
  let hi = Math.max(...bps);
  if (hi === lo) {
    hi += 1;
    lo -= 1;
  }
  const x = (t) => PAD + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD * 2);
  const y = (bp) => H - PAD - ((bp - lo) / (hi - lo)) * (H - PAD * 2);
  const pts = s.map((p) => ({ ...p, x: x(p.t), y: y(p.bp) }));
  return { pts, line: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') };
});

const shortDay = (day) => day.slice(5).replace('-', '/');
const signed = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));
</script>

<template>
  <div class="text-sm">
    <p v-if="!character" class="text-xs text-stone-500 dark:text-stone-400">
      캐릭터를 저장하면 그날그날의 전투력이 기록되어 여기에 그래프로 보입니다.
    </p>

    <template v-else>
      <p v-if="loading" class="text-xs text-stone-400">기록을 불러오는 중…</p>
      <p v-else-if="loadError" class="text-xs text-rose-600 dark:text-rose-400">{{ loadError }}</p>

      <template v-if="series.length">
        <div class="flex items-baseline justify-between gap-2">
          <span class="text-xs text-stone-500 dark:text-stone-400">{{ character.name }}</span>
          <span class="text-base font-bold tabular-nums text-stone-900 dark:text-stone-50">{{ fmt(last.bp) }}</span>
        </div>

        <svg
          v-if="chart"
          :viewBox="`0 0 ${W} ${H}`"
          class="w-full h-24 mt-1"
          role="img"
          :aria-label="`${shortDay(series[0].day)}부터 ${shortDay(last.day)}까지 전투력 ${signed(totalDiff)}`"
        >
          <polyline
            :points="chart.line"
            fill="none"
            class="stroke-cyan-500 dark:stroke-cyan-400"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
          />
          <circle
            v-for="p in chart.pts"
            :key="p.day"
            :cx="p.x"
            :cy="p.y"
            r="3"
            class="fill-white dark:fill-stone-800 stroke-cyan-600 dark:stroke-cyan-300"
            stroke-width="1.5"
          >
            <title>{{ shortDay(p.day) }} · {{ fmt(p.bp) }}</title>
          </circle>
        </svg>
        <div v-if="chart" class="flex justify-between text-[10px] text-stone-400 tabular-nums">
          <span>{{ shortDay(series[0].day) }}</span>
          <span>{{ shortDay(last.day) }}</span>
        </div>

        <dl class="mt-2 space-y-0.5 text-xs tabular-nums">
          <div v-if="series.length >= 2" class="flex justify-between">
            <dt class="text-stone-500 dark:text-stone-400">기록 시작 대비</dt>
            <dd :class="totalDiff > 0 ? 'text-emerald-600 dark:text-emerald-400' : totalDiff < 0 ? 'text-rose-600 dark:text-rose-400' : ''">
              {{ signed(totalDiff) }} ({{ totalPct >= 0 ? '+' : '' }}{{ totalPct.toFixed(2) }}%)
            </dd>
          </div>
          <div v-if="recent !== null" class="flex justify-between">
            <dt class="text-stone-500 dark:text-stone-400">최근 30일</dt>
            <dd :class="recent > 0 ? 'text-emerald-600 dark:text-emerald-400' : recent < 0 ? 'text-rose-600 dark:text-rose-400' : ''">
              {{ signed(recent) }}
            </dd>
          </div>
        </dl>

        <p v-if="series.length < 2" class="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
          오늘부터 기록이 쌓입니다. 다른 날 다시 저장하면 그래프가 그려집니다.
        </p>
        <p v-else-if="!isLoggedIn" class="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
          이 브라우저에만 기록됩니다. 로그인하면 서버 저장 이력으로 어느 기기에서나 볼 수 있습니다.
        </p>
      </template>
    </template>
  </div>
</template>

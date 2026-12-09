<script setup>
// 목표 전투력 역산 — 목표 BP 를 넣으면 스탯 하나만 올릴 때 각각 얼마가 필요한지 보여 준다.
//   계산은 utils/targetBp.js (효율 분석과 같은 옵션 단위·솔버).
import { computed, ref } from 'vue';
import { calculateBattlePower, getStatLabel } from '../utils/battlePower.js';
import { solveTargetBp } from '../utils/targetBp.js';
import { fmtRound as fmt } from '../utils/format.js';
import NumInput from './NumInput.vue';

const props = defineProps({
  stats: { type: Object, required: true },
});

const baseBP = computed(() => calculateBattlePower(props.stats));
const target = ref(0);

// 빠른 목표 — 현재 BP 의 +1% / +3% / +5% / +10%
const QUICK = [1, 3, 5, 10];
function setQuick(p) {
  target.value = Math.ceil(baseBP.value * (1 + p / 100));
}

const result = computed(() => solveTargetBp(props.stats, target.value));

// 스탯마다 단위(누적%·가산값·표시%)가 달라 필요량 크기로 정렬하면 의미가 없다.
//   목록 순서를 그대로 두고, 도달 불가만 맨 뒤로 보낸다.
const rows = computed(() => {
  const r = result.value;
  if (!r) return [];
  return [...r.rows].sort((a, b) => Number(b.reachable) - Number(a.reachable));
});

function amountLabel(row) {
  if (!row.reachable) return '도달 불가';
  const v = row.amount;
  const n = v >= 100 ? Math.ceil(v).toLocaleString('ko-KR') : (Math.ceil(v * 100) / 100).toLocaleString('ko-KR');
  if (row.unit === 'raw') return `+${n}`;
  return `+${n}%`;
}

function unitNote(row) {
  if (row.unit === 'pct') return '누적 %';
  if (row.unit === 'raw') return '가산값';
  return '표시값 그대로';
}

const gapPct = computed(() =>
  result.value && baseBP.value > 0 ? (result.value.gap / baseBP.value) * 100 : 0,
);
</script>

<template>
  <section class="rounded-xl bg-white dark:bg-stone-800/60 ring-1 ring-stone-200 dark:ring-stone-700 p-5">
    <p class="text-xs text-stone-500 dark:text-stone-400 mb-3">
      목표 전투력을 넣으면, 스탯 <strong>하나만</strong> 올려서 도달하려면 각각 얼마가 필요한지 계산합니다.
    </p>

    <div
      v-if="baseBP <= 0"
      class="text-sm text-stone-500 dark:text-stone-400 py-4 text-center bg-stone-50 dark:bg-stone-900/40 rounded-lg"
    >
      먼저 위에서 <strong>캐릭터 T창 정보</strong>를 입력해주세요.
    </div>

    <template v-else>
      <div class="flex flex-wrap items-end gap-3 mb-4">
        <label class="block">
          <span class="block text-xs font-medium text-stone-600 dark:text-stone-300 mb-1">목표 전투력</span>
          <NumInput
            v-model="target"
            :placeholder="fmt(baseBP)"
            class="w-44 rounded-md border-0 ring-1 ring-stone-300 dark:ring-stone-600 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 px-3 py-2 text-sm tabular-nums focus:ring-2 focus:ring-cyan-500 focus:outline-none"
          />
        </label>
        <div class="flex gap-1">
          <button
            v-for="p in QUICK"
            :key="p"
            type="button"
            @click="setQuick(p)"
            class="h-9 px-2.5 rounded-md text-xs ring-1 ring-stone-300 dark:ring-stone-600 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 tabular-nums transition"
          >
            +{{ p }}%
          </button>
        </div>
      </div>

      <p v-if="target > 0 && !result" class="text-xs text-stone-500 dark:text-stone-400">
        현재 전투력({{ fmt(baseBP) }})보다 큰 값을 넣어 주세요.
      </p>

      <template v-if="result">
        <p class="text-xs text-stone-600 dark:text-stone-300 mb-2 tabular-nums">
          현재 {{ fmt(result.baseBP) }} → 목표까지
          <strong class="text-cyan-700 dark:text-cyan-400">+{{ fmt(result.gap) }}</strong>
          ({{ gapPct.toFixed(2) }}%)
        </p>
        <ul class="divide-y divide-stone-100 dark:divide-stone-700/60">
          <li
            v-for="row in rows"
            :key="row.key"
            class="flex items-center justify-between gap-3 py-1.5 text-sm"
          >
            <span class="min-w-0">
              <span class="text-stone-700 dark:text-stone-200">{{ getStatLabel(stats.type, row.key) }}</span>
              <span class="ml-1 text-[10px] text-stone-400 dark:text-stone-500">{{ unitNote(row) }}</span>
            </span>
            <span
              :class="[
                'tabular-nums font-semibold shrink-0',
                row.reachable ? 'text-stone-800 dark:text-stone-100' : 'text-stone-400 dark:text-stone-500 font-normal',
              ]"
              :title="row.approx ? '옵션 한 단계가 목표보다 커서 근사값입니다' : ''"
            >
              {{ row.approx ? '≈ ' : '' }}{{ amountLabel(row) }}
            </span>
          </li>
        </ul>
        <p class="mt-2 text-[11px] text-stone-400 dark:text-stone-500">
          스탯 하나만 올린다고 가정한 값입니다. 여러 스탯을 함께 올리면 각각 이보다 적게 필요합니다.
        </p>
      </template>
    </template>
  </section>
</template>

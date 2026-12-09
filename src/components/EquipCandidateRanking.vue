<script setup>
// 장비 후보 순위 — '새 장비' 칸에 넣은 옵션을 후보로 담아 두고,
//   모든 후보를 같은 '현재 장비' 기준으로 비교해 BP 상승 순으로 줄 세운다.
//   후보는 이 브라우저(localStorage)에만 남는다 — 캐릭터 데이터가 아니라 장비 비교용 메모.
import { computed, ref, watch } from 'vue';
import { compareEquipment, EQUIP_KEYS } from '../utils/battlePower.js';
import { fmtRound as fmt } from '../utils/format.js';

const props = defineProps({
  stats: { type: Object, required: true },
  oldEquip: { type: Object, required: true },
  newEquip: { type: Object, required: true },
});
const emit = defineEmits(['update:newEquip']);

const STORAGE_KEY = 'latale.equipCandidates.v1';
const MAX_CANDIDATES = 20;

function load() {
  try {
    const arr = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter((c) => c && c.equip && typeof c.equip === 'object') : [];
  } catch {
    return [];
  }
}
const candidates = ref(load());
watch(
  candidates,
  (v) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(v));
    } catch {
      /* 저장 불가 — 이번 세션에서만 유지 */
    }
  },
  { deep: true },
);

const newEquipFilled = computed(() => EQUIP_KEYS.some((k) => Number(props.newEquip[k] || 0) !== 0));

const nameInput = ref('');
let seq = 0;
function addCandidate() {
  if (!newEquipFilled.value) return;
  const n = candidates.value.length + 1;
  const name = nameInput.value.trim() || `후보 ${n}`;
  const equip = Object.fromEntries(EQUIP_KEYS.map((k) => [k, Number(props.newEquip[k] || 0)]).filter(([, v]) => v !== 0));
  candidates.value = [
    ...candidates.value,
    { id: `${Date.now().toString(36)}_${(seq += 1)}`, name, equip },
  ].slice(-MAX_CANDIDATES);
  nameInput.value = '';
}

function removeCandidate(id) {
  candidates.value = candidates.value.filter((c) => c.id !== id);
}

function loadCandidate(c) {
  emit('update:newEquip', { ...Object.fromEntries(EQUIP_KEYS.map((k) => [k, 0])), ...c.equip });
}

// ranked 의 항목은 정렬용 복사본이라 원본(candidates)을 id 로 찾아 고친다.
function rename(c, e) {
  const v = String(e.target.value || '').trim();
  const orig = candidates.value.find((x) => x.id === c.id);
  if (v && orig) orig.name = v.slice(0, 30);
  else e.target.value = c.name;
}

const ranked = computed(() =>
  candidates.value
    .map((c) => ({ ...c, result: compareEquipment(props.stats, props.oldEquip, c.equip) }))
    .sort((a, b) => b.result.change - a.result.change),
);

// 지금 '새 장비' 칸 내용이 어느 후보와 같은지 — 불러온 후보 표시용
const activeCandidateId = computed(() => {
  const cur = props.newEquip;
  const hit = candidates.value.find((c) =>
    EQUIP_KEYS.every((k) => Number(cur[k] || 0) === Number(c.equip[k] || 0)),
  );
  return hit?.id ?? null;
});

const signed = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));
</script>

<template>
  <section class="rounded-xl bg-white dark:bg-stone-800/60 ring-1 ring-stone-200 dark:ring-stone-700 p-5">
    <header class="mb-2">
      <h3 class="text-sm font-semibold text-stone-700 dark:text-stone-200">🏆 후보 순위</h3>
      <p class="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
        여러 장비를 비교할 때 '새 장비' 칸을 채우고 후보로 담으세요. 담은 후보들을 같은 현재 장비 기준으로 줄 세웁니다.
      </p>
    </header>

    <form class="flex flex-wrap items-center gap-2 mb-3" @submit.prevent="addCandidate">
      <input
        v-model="nameInput"
        type="text"
        maxlength="30"
        :placeholder="`후보 ${candidates.length + 1}`"
        class="w-40 rounded-md border-0 ring-1 ring-stone-300 dark:ring-stone-600 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 px-3 py-1.5 text-sm focus:ring-2 focus:ring-cyan-500 focus:outline-none"
      />
      <button
        type="submit"
        :disabled="!newEquipFilled"
        class="h-8 px-3 rounded-md text-sm font-semibold bg-cyan-600 hover:bg-cyan-700 text-white disabled:opacity-40 transition"
      >
        지금 '새 장비'를 후보로 담기
      </button>
      <span v-if="!newEquipFilled" class="text-[11px] text-stone-400 dark:text-stone-500">새 장비 칸이 비어 있습니다</span>
    </form>

    <p
      v-if="!ranked.length"
      class="text-xs text-stone-400 dark:text-stone-500 py-3 text-center bg-stone-50 dark:bg-stone-900/40 rounded-lg"
    >
      아직 담은 후보가 없습니다.
    </p>

    <ol v-else class="space-y-1.5">
      <li
        v-for="(c, i) in ranked"
        :key="c.id"
        :class="[
          'flex items-center gap-2 rounded-lg px-2 py-1.5 ring-1',
          c.id === activeCandidateId
            ? 'ring-cyan-400 dark:ring-cyan-600 bg-cyan-50/50 dark:bg-cyan-900/10'
            : 'ring-stone-200 dark:ring-stone-700',
        ]"
      >
        <span class="w-6 text-center text-xs font-bold tabular-nums text-stone-500 dark:text-stone-400">{{ i + 1 }}</span>
        <input
          :value="c.name"
          @change="rename(c, $event)"
          maxlength="30"
          aria-label="후보 이름"
          class="min-w-0 flex-1 bg-transparent text-sm text-stone-800 dark:text-stone-100 rounded px-1 focus:ring-1 focus:ring-cyan-500 focus:outline-none"
        />
        <span
          :class="[
            'shrink-0 text-sm font-semibold tabular-nums',
            c.result.change > 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : c.result.change < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-stone-500',
          ]"
        >
          {{ signed(c.result.change) }}
          <span class="text-[10px] font-normal">({{ c.result.changePercent >= 0 ? '+' : '' }}{{ c.result.changePercent.toFixed(2) }}%)</span>
        </span>
        <button
          type="button"
          @click="loadCandidate(c)"
          class="shrink-0 h-7 px-2 rounded text-xs ring-1 ring-stone-300 dark:ring-stone-600 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition"
          title="이 후보를 '새 장비' 칸에 불러와 자세히 봅니다"
        >
          불러오기
        </button>
        <button
          type="button"
          @click="removeCandidate(c.id)"
          class="shrink-0 h-7 w-7 rounded text-xs text-stone-400 hover:text-rose-600 hover:bg-stone-50 dark:hover:bg-stone-700 transition"
          :aria-label="`${c.name} 삭제`"
        >
          ✕
        </button>
      </li>
    </ol>
  </section>
</template>

<script setup>
// 캐릭터 나란히 비교 — 저장된 캐릭터 두 개(본캐·부캐 등)의 스탯 차이와 전투력 차이.
//   활성 캐릭터는 저장 전 변경까지 보이도록 지금 화면 값을 쓴다.
import { computed, ref, watch } from 'vue';
import { useCharacterStorage } from '../composables/useCharacterStorage.js';
import { diffStats, fmtSigned, fmtStat } from '../utils/statDiff.js';
import { fmtRound as fmt } from '../utils/format.js';

const props = defineProps({
  currentStats: { type: Object, required: true },
});

const { characters, activeId } = useCharacterStorage();

const leftId = ref(null);
const rightId = ref(null);

// 기본 선택 — 왼쪽은 활성 캐릭터, 오른쪽은 그 밖의 첫 캐릭터
watch(
  () => [characters.value.map((c) => c.id).join(','), activeId.value],
  () => {
    const ids = characters.value.map((c) => c.id);
    if (!ids.includes(leftId.value)) leftId.value = activeId.value ?? ids[0] ?? null;
    if (!ids.includes(rightId.value) || rightId.value === leftId.value) {
      rightId.value = ids.find((id) => id !== leftId.value) ?? null;
    }
  },
  { immediate: true },
);

function statsOf(id) {
  if (id === activeId.value) return props.currentStats;
  return characters.value.find((c) => c.id === id)?.stats || null;
}
const nameOf = (id) => characters.value.find((c) => c.id === id)?.name || '';

const showAll = ref(false);

const diff = computed(() => {
  const a = statsOf(leftId.value);
  const b = statsOf(rightId.value);
  if (!a || !b || leftId.value === rightId.value) return null;
  return diffStats(a, b, { onlyChanged: !showAll.value });
});

function swap() {
  [leftId.value, rightId.value] = [rightId.value, leftId.value];
}
</script>

<template>
  <div class="text-sm">
    <p v-if="characters.length < 2" class="text-xs text-stone-500 dark:text-stone-400">
      캐릭터를 두 개 이상 저장하면 본캐·부캐처럼 나란히 비교할 수 있습니다.
    </p>

    <template v-else>
      <div class="flex items-center gap-1.5">
        <select
          v-model="leftId"
          aria-label="기준 캐릭터"
          class="min-w-0 flex-1 rounded-md border-0 ring-1 ring-stone-300 dark:ring-stone-600 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 px-2 py-1.5 text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
        >
          <option v-for="c in characters" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
        <button
          type="button"
          @click="swap"
          class="shrink-0 h-7 w-7 rounded text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-700"
          aria-label="좌우 바꾸기"
          title="좌우 바꾸기"
        >
          ⇄
        </button>
        <select
          v-model="rightId"
          aria-label="비교 캐릭터"
          class="min-w-0 flex-1 rounded-md border-0 ring-1 ring-stone-300 dark:ring-stone-600 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 px-2 py-1.5 text-xs focus:ring-2 focus:ring-cyan-500 focus:outline-none"
        >
          <option v-for="c in characters" :key="c.id" :value="c.id">{{ c.name }}</option>
        </select>
      </div>

      <p v-if="leftId === rightId" class="mt-2 text-xs text-stone-500">서로 다른 캐릭터를 골라 주세요.</p>

      <template v-else-if="diff">
        <div class="mt-3 grid grid-cols-[1fr_auto_1fr] items-baseline gap-1 text-center tabular-nums">
          <span class="font-bold text-stone-900 dark:text-stone-50">{{ fmt(diff.bpA) }}</span>
          <span class="text-[10px] text-stone-400">전투력</span>
          <span class="font-bold text-stone-900 dark:text-stone-50">{{ fmt(diff.bpB) }}</span>
        </div>
        <p class="mt-0.5 text-center text-xs tabular-nums">
          <span class="text-stone-500 dark:text-stone-400">{{ nameOf(rightId) }} 쪽이 </span>
          <strong :class="diff.bpDiff > 0 ? 'text-emerald-600 dark:text-emerald-400' : diff.bpDiff < 0 ? 'text-rose-600 dark:text-rose-400' : ''">
            {{ fmtSigned(Math.round(diff.bpDiff)) }} ({{ diff.bpDiffPct >= 0 ? '+' : '' }}{{ diff.bpDiffPct.toFixed(2) }}%)
          </strong>
        </p>

        <table class="mt-3 w-full text-[11px] tabular-nums">
          <thead>
            <tr class="text-stone-400 dark:text-stone-500">
              <th class="text-left font-normal pb-1">스탯</th>
              <th class="text-right font-normal pb-1 truncate max-w-[4.5rem]">{{ nameOf(leftId) }}</th>
              <th class="text-right font-normal pb-1 truncate max-w-[4.5rem]">{{ nameOf(rightId) }}</th>
              <th class="text-right font-normal pb-1">차이</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in diff.rows" :key="r.key" class="border-t border-stone-100 dark:border-stone-700/60">
              <td class="py-1 pr-1 text-stone-600 dark:text-stone-300 truncate max-w-[6rem]" :title="r.label">{{ r.label }}</td>
              <td class="py-1 px-1 text-right text-stone-500 dark:text-stone-400">{{ fmtStat(r.a) }}</td>
              <td class="py-1 px-1 text-right text-stone-800 dark:text-stone-100">{{ fmtStat(r.b) }}</td>
              <td
                :class="[
                  'py-1 pl-1 text-right',
                  r.diff > 0 ? 'text-emerald-600 dark:text-emerald-400' : r.diff < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-stone-400',
                ]"
              >
                {{ r.diff === 0 ? '—' : fmtSigned(r.diff) }}
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!diff.rows.length" class="mt-2 text-xs text-stone-500">스탯이 모두 같습니다.</p>
        <button
          type="button"
          @click="showAll = !showAll"
          class="mt-2 text-[11px] text-stone-500 dark:text-stone-400 hover:underline"
        >
          {{ showAll ? '다른 스탯만 보기' : '같은 스탯도 모두 보기' }}
        </button>
      </template>
    </template>
  </div>
</template>

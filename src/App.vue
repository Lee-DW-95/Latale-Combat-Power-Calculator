<script setup>
import { computed, defineAsyncComponent, nextTick, ref, shallowRef, toRaw, watch } from 'vue';
import {
  calculateBattlePower,
  compareEquipment,
  createEmptyEquipment,
  createEmptyStats,
  EQUIP_KEYS,
} from './utils/battlePower.js';

import StatInputForm from './components/StatInputForm.vue';
import CollapsibleSection from './components/CollapsibleSection.vue';
import BpSummaryBar from './components/BpSummaryBar.vue';
import EfficiencyPanel from './components/EfficiencyPanel.vue';
import TargetBpPanel from './components/TargetBpPanel.vue';
import MemorialLoadoutPanel from './components/MemorialLoadoutPanel.vue';
import SpecupAdvisorPanel from './components/SpecupAdvisorPanel.vue';
import RuneWordLoadoutPanel from './components/RuneWordLoadoutPanel.vue';
import RelicActivePanel from './components/RelicActivePanel.vue';
import EquipmentCompare from './components/EquipmentCompare.vue';
import ResultDisplay from './components/ResultDisplay.vue';
import EquipCandidateRanking from './components/EquipCandidateRanking.vue';
import CharacterList from './components/CharacterList.vue';
import GrowthPanel from './components/GrowthPanel.vue';
import CharacterCompare from './components/CharacterCompare.vue';
import DarkModeToggle from './components/DarkModeToggle.vue';
import InstallBanner from './components/InstallBanner.vue';
import TabLoading from './components/TabLoading.vue';
// import DamagePredict from './components/DamagePredict.vue'; // 대미지 예측 탭 — DB 작업 보류로 일시 숨김
// import RelicSimulator from './components/RelicSimulator.vue'; // 기존 성물 환산기 (전용석/공용석 합산) — 보존, 추후 부활용
import AuthModal from './components/AuthModal.vue';
import MigrationModal from './components/MigrationModal.vue';
import { useAuth } from './composables/useAuth.js';
import { useCharacterStorage } from './composables/useCharacterStorage.js';
import { createSampleStats } from './data/sampleStats.js';
import { sanitizeMemorialCards } from './utils/memorialLoadout.js';
import { sanitizeRuneword } from './utils/runewordLoadout.js';
import { decodeShare, takeShareParam } from './utils/shareLink.js';

// ============================================================
// 탭 컴포넌트 지연 로딩 — 기본 탭(전투력 계산)이 아닌 탭은 처음 누를 때 청크를 받는다.
//   각 시뮬은 확률표·룬 데이터 등 큰 데이터 모듈을 끌고 오므로 메인 청크에서 분리해
//   첫 진입 다운로드를 줄인다. 로딩 중에는 단순 텍스트만 보여준다.
// ============================================================
function lazyTab(loader) {
  return defineAsyncComponent({ loader, loadingComponent: TabLoading, delay: 0 });
}
const MemorialSimulator = lazyTab(() => import('./components/MemorialSimulator.vue'));
const EnchantSimulator = lazyTab(() => import('./components/EnchantSimulator.vue'));
const RelicGachaSimulator = lazyTab(() => import('./components/RelicGachaSimulator.vue'));
const AwakeningSimulator = lazyTab(() => import('./components/AwakeningSimulator.vue'));
const ItemAwakeningSimulator = lazyTab(() => import('./components/ItemAwakeningSimulator.vue'));
const RuneWordSimulator = lazyTab(() => import('./components/RuneWordSimulator.vue'));
const AdventureView = lazyTab(() => import('./components/AdventureView.vue'));
const AdventureQuickView = lazyTab(() => import('./components/AdventureQuickView.vue'));
const AdventureAi = lazyTab(() => import('./components/AdventureAi.vue'));
const ChangeHistory = lazyTab(() => import('./components/ChangeHistory.vue'));
const DamageCalc = lazyTab(() => import('./components/DamageCalc.vue'));

// ============================================================
// 인증 상태 + 모달 트리거
// ============================================================
const { isLoggedIn, nickname: authNickname, privileged, admin, logout } = useAuth();
const authModalOpen = ref(false);
const authModalInitialStep = ref('login');

function openAuth(step = 'login') {
  authModalInitialStep.value = step;
  authModalOpen.value = true;
}

// ============================================================
// 캐릭터 영속화 — 활성 캐릭터의 stats / awak_stones 자동 동기화 & 자동 저장.
// ============================================================
const {
  characters,
  activeCharacter,
  saveCharacter,
  conflict: saveConflict,
  adoptServerCharacter,
  getLocalCharacterPreview,
  migrateLocalToServer,
} = useCharacterStorage();

// ──── 마이그레이션 다이얼로그 (localStorage → 서버) ────
const migrationOpen = ref(false);
const migrationLocalChars = ref([]);

function checkMigration() {
  if (!isLoggedIn.value) return;
  const preview = getLocalCharacterPreview();
  if (preview.length > 0) {
    migrationLocalChars.value = preview;
    migrationOpen.value = true;
  }
}

// 새 로그인 / 회원가입 / 복구 직후, 그리고 새로고침 시 로그인 상태로 부활했을 때 모두 검사.
watch(isLoggedIn, (now) => {
  if (now) checkMigration();
});
// onMounted 대용 — script setup 평가 시점에서 isLoggedIn 이 true 면 1회 검사.
if (isLoggedIn.value) {
  // nextTick 으로 미루어 다른 컴포넌트 마운트 사이클과 분리.
  Promise.resolve().then(checkMigration);
}

async function onMigrationConfirm({ resolve, reject }) {
  try {
    const result = await migrateLocalToServer();
    resolve(result);
  } catch (err) {
    reject(err);
  }
}

// ============================================================
// 탭 상태
// ============================================================
// 주소 해시(#memorial 등)로 탭을 기억한다 — 새로고침·링크 공유 시 같은 탭이 열린다.
//   존재하지 않거나 권한 없는 탭 id 면 calc 로 돌아간다 (권한 검사는 아래 canSeeRestricted watch).
function tabFromHash() {
  const id = (typeof window !== 'undefined' ? window.location.hash : '').replace(/^#/, '');
  return id && TABS.some((t) => t.id === id) ? id : 'calc';
}
const activeTab = ref('calc');

// ── 탭 노출 게이팅 ──────────────────────────────────────────
// 전투력 계산은 우리 고유 저작물이라 항상 공개. 나머지 탭(메모리얼/인챈트/성물/
// 각성석/어드벤처)은 외부 자료(lataleinfo·게임 자산) 의존이라 저작권 이슈를 피하기 위해
// 권한이 있는 계정에게만 노출한다. 권한은 서버 DB(users.privileged)에 있고 /auth/me 로 받아온다.
//   부여: sqlite3 latale.db "UPDATE users SET privileged=1 WHERE nickname='닉네임'" — 재시작 불필요, 다음 접속부터 반영.
//   ⚠ 이건 프론트엔드 클라이언트 게이팅 — 번들 JS/localStorage 를 파면 우회 가능하다.
//   민감 데이터 완전 은닉이 목적이 아니라 "일반 사용자에게 노출하지 않는" 소프트 게이트.
//   토큰 기반 로그인(isLoggedIn)을 전제로 하되, 진짜 보호가 필요하면 서버측 검증 필요.

// 로컬 개발 환경(vite dev / localhost 프리뷰)에서는 로그인 없이 모든 탭을 연다.
//   로컬은 백엔드(localhost:8000)를 안 띄우면 로그인 자체가 안 돼서 제한 탭을 볼 수 없다.
//   조건을 좁게 잡아 배포본에는 영향이 없도록 한다:
//     · import.meta.env.DEV  → vite dev 서버에서만 true (build 결과물은 항상 false)
//     · hostname 정확 일치   → Vercel 배포본 제외. Tauri 데스크탑은 tauri.localhost 라 제외됨.
//     · Tauri 는 OS 에 따라 tauri://localhost 로 뜰 수 있어 명시적으로 제외한다.
const LOCAL_HOSTNAMES = ['localhost', '127.0.0.1', '[::1]'];
const isTauriApp =
  typeof window !== 'undefined' &&
  ('__TAURI__' in window || '__TAURI_INTERNALS__' in window || window.location.protocol === 'tauri:');
const isLocalDev =
  !isTauriApp &&
  (import.meta.env.DEV ||
    (typeof window !== 'undefined' && LOCAL_HOSTNAMES.includes(window.location.hostname)));

const TABS = [
  { id: 'calc', label: '🛡️ 전투력 계산', short: '🛡️ 전투력', desc: '장비 교체 시 BP 변화 시뮬' },
  { id: 'memorial', label: '🎲 메모리얼', desc: '목표 옵션 도달까지 시도 횟수', restricted: true, group: 'sim' },
  { id: 'enchant', label: '🔨 인챈트', desc: '장비 인챈트 / 특수장비 강화', restricted: true, group: 'sim' },
  // { id: 'damage', label: '🎯 대미지 예측', desc: '스킬계수 + 캘리브레이션' }, // DB 작업 보류로 일시 숨김
  // { id: 'relic', label: '🌟 성물 환산', desc: '성물 레벨 + 전용석/공용석 합산' }, // 기존 환산기 — 임시 비활성
  { id: 'relicGacha', label: '🌟 성물', desc: '신성의 돌 / 전용석 뽑기 시뮬', restricted: true, group: 'sim' },
  { id: 'awakening', label: '💎 각성석', desc: '(기간제) 상급 각성석 돌려보기', restricted: true, group: 'sim' },
  { id: 'itemAwakening', label: '💠 아이템 각성', desc: '장비/파츠 종류별 각성 옵션 뽑기', restricted: true, group: 'sim' },
  { id: 'runeword', label: '🔮 룬워드', desc: '룬워드 점수 책정 + 목표 옵션 도달 확률', restricted: true, group: 'sim' },
  { id: 'damage', label: '💥 대미지 계산', short: '💥 대미지', desc: '공식 기반 실제 대미지 (실측 검증 전)', restricted: true },
  { id: 'adventure', label: '🗺️ 어드벤처', desc: '어드벤처 단계별 버프 + 전체 지도', restricted: true },
  // 게임을 켜둔 채 옆에 띄워 쓰는 용도라 로그인 조건 없이 항상 노출한다.
  { id: 'adventureQuick', label: '⚡ 어드벤처 빠른보기', short: '⚡ 빠른보기', desc: '게임 옆에 띄워놓고 쓰는 행운카드 판단용' },
  // 실험 기능 — users.admin 계정에게만 노출.
  { id: 'adventureAi', label: '🤖 어드벤처 AI', short: '🤖 AI', desc: '현재 상태에서 주사위/카드 중 무엇을 쓸지 추천', adminOnly: true },
  { id: 'history', label: '📜 변경 이력', short: '📜 이력', desc: '전체 사용자의 캐릭터 생성·수정·삭제 기록', adminOnly: true },
];

// 탭이 많아 한 줄에 다 안 들어가므로 시뮬레이터 6종은 상위 탭 하나로 묶고, 고르면 아래 줄에 하위 탭을 띄운다.
const TAB_GROUPS = {
  sim: { label: '🎲 시뮬레이터', short: '🎲 시뮬', desc: '메모리얼 · 인챈트 · 성물 · 각성석 · 아이템 각성 · 룬워드' },
};

// 탭 ↔ 주소 해시 동기화
activeTab.value = tabFromHash();
watch(activeTab, (id) => {
  if (typeof window === 'undefined') return;
  const next = id === 'calc' ? '' : `#${id}`;
  if (window.location.hash !== next) history.replaceState(null, '', `${window.location.pathname}${window.location.search}${next}`);
});
if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => {
    const id = tabFromHash();
    if (id !== activeTab.value) activeTab.value = id;
  });
}

// 탭 바 방향키 이동 (role=tablist 접근성) — ←/→ 로 인접 탭, Home/End 로 양끝
function onTabKeydown(e, idx, items, pick) {
  let next = null;
  if (e.key === 'ArrowRight') next = (idx + 1) % items.length;
  else if (e.key === 'ArrowLeft') next = (idx - 1 + items.length) % items.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = items.length - 1;
  if (next === null) return;
  e.preventDefault();
  pick(items[next]);
  e.currentTarget.parentElement?.children[next]?.focus();
}

// 제한 탭 노출 여부 — 로컬 개발이거나, 로그인 + 서버가 준 권한.
const canSeeRestricted = computed(() => isLocalDev || (isLoggedIn.value && privileged.value));
// 관리자 전용 탭 노출 여부 — users.admin.
const canSeeAdmin = computed(() => isLocalDev || (isLoggedIn.value && admin.value));

const tabAllowed = (t) => (!t.restricted || canSeeRestricted.value) && (!t.adminOnly || canSeeAdmin.value);

// 실제로 그릴 탭 목록.
const visibleTabs = computed(() => TABS.filter(tabAllowed));

// 그룹 안에서 마지막으로 본 하위 탭 — 상위 탭을 다시 누르면 그 탭으로 돌아간다
const lastInGroup = ref({});
watch(
  activeTab,
  (id) => {
    const g = TABS.find((t) => t.id === id)?.group;
    if (g) lastInGroup.value = { ...lastInGroup.value, [g]: id };
  },
  { immediate: true },
);
/** 상위 탭 줄 — 그룹은 한 칸으로 */
const primaryTabs = computed(() => {
  const out = [];
  for (const t of visibleTabs.value) {
    if (!t.group) out.push({ id: t.id, label: t.label, short: t.short, desc: t.desc });
    else if (!out.some((x) => x.id === t.group)) out.push({ id: t.group, ...TAB_GROUPS[t.group], group: true });
  }
  return out;
});
const activeGroup = computed(() => TABS.find((t) => t.id === activeTab.value)?.group || null);
const activePrimary = computed(() => activeGroup.value || activeTab.value);
const subTabs = computed(() => (activeGroup.value ? visibleTabs.value.filter((t) => t.group === activeGroup.value) : []));
function selectPrimary(item) {
  if (!item.group) {
    activeTab.value = item.id;
    return;
  }
  const members = visibleTabs.value.filter((t) => t.group === item.id);
  const last = lastInGroup.value[item.id];
  activeTab.value = members.some((t) => t.id === last) ? last : members[0]?.id || 'calc';
}
const selectSub = (t) => (activeTab.value = t.id);
// 모바일에서 탭 줄이 가로로 넘칠 때, 선택된 탭이 화면 밖에 있으면 보이는 곳까지 스크롤
watch(activeTab, () =>
  nextTick(() => {
    if (typeof document === 'undefined') return;
    // scrollIntoView 는 페이지 세로 위치까지 움직일 수 있어 탭 줄의 scrollLeft 만 조정한다
    document.querySelectorAll('header [role="tab"][aria-selected="true"]').forEach((el) => {
      const nav = /** @type {HTMLElement} */ (el).parentElement;
      if (!nav) return;
      const b = /** @type {HTMLElement} */ (el);
      if (b.offsetLeft < nav.scrollLeft) nav.scrollLeft = b.offsetLeft - 16;
      else if (b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = b.offsetLeft + b.offsetWidth - nav.clientWidth + 16;
    });
  }),
  { immediate: true },
);

// 권한이 사라졌는데(로그아웃 등) 제한·관리자 탭을 보고 있으면 전투력 탭으로 되돌림.
watch(
  [canSeeRestricted, canSeeAdmin],
  () => {
    const cur = TABS.find((t) => t.id === activeTab.value);
    if (cur && !tabAllowed(cur)) activeTab.value = 'calc';
  },
  { immediate: true },
);

// ============================================================
// 전투력 계산 탭 상태 (기존)
// ============================================================
const stats = ref(createEmptyStats('P'));
const awakStones = ref([]); // 활성 캐릭터의 각성석 옵션 — EfficiencyPanel 과 v-model 양방향.
const memorials = ref([]);  // 활성 캐릭터의 보유 메모리얼 카드 — MemorialLoadoutPanel 과 v-model 양방향.
const runeword = ref(sanitizeRuneword([])); // 활성 캐릭터의 장착 룬워드 (룬 id 8개) — RuneWordLoadoutPanel 과 양방향.
const skillConfigs = ref({}); // 활성 캐릭터의 대미지 탭 스킬 설정 (직업·스킬·각성·특화석) — SkillDamagePanel 과 양방향.
const relics = ref({}); // 활성 캐릭터의 성물 발동 시뮬 세팅 — RelicActivePanel 과 양방향.
const damageSettings = ref({}); // 활성 캐릭터의 대미지 탭 입력 (몬스터·레벨·토글·스탯 조정) — DamageCalc 와 양방향.
const oldEquip = ref(createEmptyEquipment());
const newEquip = ref(createEmptyEquipment());

const battlePower = computed(() => calculateBattlePower(stats.value));

const result = computed(() => {
  const hasAnyDiff = EQUIP_KEYS.some(
    (k) => Number(oldEquip.value[k] || 0) !== Number(newEquip.value[k] || 0)
  );
  if (!hasAnyDiff) return null;
  return compareEquipment(panelStats.value, oldEquip.value, newEquip.value);
});

function resetEquipment() {
  oldEquip.value = createEmptyEquipment();
  newEquip.value = createEmptyEquipment();
}

// ── 빈 상태 온보딩 — 입력이 하나도 없고 활성 캐릭터도 없을 때 예시 데이터 제안 ──
// 저장된 캐릭터가 있으면(로그인 사용자 등) 온보딩 대신 목록에서 고르면 되므로 띄우지 않는다.
const showOnboarding = computed(
  () => battlePower.value === 0 && !activeCharacter.value && characters.value.length === 0,
);

function loadSampleStats() {
  // 활성 캐릭터가 없는 상태에서만 호출되므로 자동 저장을 트리거하지 않는다 (체험용 일회성).
  stats.value = createSampleStats();
}

// ============================================================
// 활성 캐릭터 ↔ 작업영역 (stats / awakStones / memorials / runeword) 양방향 동기화 + 자동 저장
// ============================================================
// 활성 캐릭터 변경 시 작업영역을 그 캐릭터 데이터로 교체. 이 변경은 자동 저장
// 디바운스를 트리거해선 안 되므로 applying 플래그로 1틱 차단한다.
let applyingFromCharacter = false;

// 캐릭터 데이터 → 작업영역. 활성 캐릭터 전환과 "서버 저장본 불러오기" 가 같이 쓴다.
async function applyCharacterToWorkspace(c) {
  applyingFromCharacter = true;
  if (c) {
    stats.value = { ...createEmptyStats(c.stats?.type || 'P'), ...c.stats };
    awakStones.value = Array.isArray(c.awak_stones) ? [...c.awak_stones] : [];
    memorials.value = sanitizeMemorialCards(c.memorials);
    runeword.value = sanitizeRuneword(c.runeword);
    skillConfigs.value = c.skill_configs && typeof c.skill_configs === 'object' ? c.skill_configs : {};
    relics.value = c.relics && typeof c.relics === 'object' ? c.relics : {};
    damageSettings.value = c.damage_settings && typeof c.damage_settings === 'object' ? c.damage_settings : {};
  }
  await nextTick();
  applyingFromCharacter = false;
}

watch(activeCharacter, (c) => applyCharacterToWorkspace(c), { immediate: true });

// ── 분석 패널용 지연 스탯 ──
//   입력칸은 키마다 stats 를 갈아끼우는데, 접힌 섹션도 v-show 로 마운트돼 있어 각성석 환산(옵션×5모드
//   이분탐색) 등이 키마다 전부 재계산됐다 — 실캐릭 기준 키 1회 0.6~1초 멈춤.
//   헤더 전투력(StatInputForm·BpSummaryBar)은 계속 즉시 갱신하고, 무거운 패널만 입력이 멈춘 뒤 한 번 계산한다.
//   반응형 Proxy 가 아닌 평범한 객체를 넘겨(shallowRef) 솔버의 수천 번 객체 복사에 붙던 추적 비용도 없앤다.
const PANEL_STATS_DELAY_MS = 250;
const panelStats = shallowRef({ ...toRaw(stats.value) });
let panelStatsTimer = null;
watch(
  stats,
  (s) => {
    clearTimeout(panelStatsTimer);
    const apply = () => { panelStats.value = { ...toRaw(s) }; };
    // 캐릭터 전환·불러오기는 타이핑이 아니므로 즉시 반영 (이전 캐릭터 분석이 잠깐 보이지 않게)
    if (applyingFromCharacter) apply();
    else panelStatsTimer = setTimeout(apply, PANEL_STATS_DELAY_MS);
  },
  { deep: true },
);

// ── 공유 링크(?c=…)로 열린 경우 — 캐릭터를 선택하지 않은 "미저장" 상태로 작업영역에 올린다.
//   활성 캐릭터가 없으니 자동 저장은 돌지 않고, 저장하려면 캐릭터 패널에서 이름을 넣고 저장하면 된다.
const sharedInfo = ref(null); // { name }
(async () => {
  const raw = takeShareParam();
  if (!raw) return;
  const p = await decodeShare(raw);
  if (!p) {
    sharedInfo.value = { error: true };
    return;
  }
  activeTab.value = 'calc';
  await applyCharacterToWorkspace({
    stats: p.stats,
    awak_stones: p.awak_stones,
    memorials: p.memorials,
    runeword: p.runeword,
  });
  sharedInfo.value = { name: p.name || '' };
})();

// 자동 저장 상태 — 헤더 인디케이터에 표시.
//   'idle'    : 변경 없음 (또는 활성 캐릭터 없음)
//   'pending' : 변경 감지, 디바운스 대기 중
//   'saving'  : 실제 API/localStorage 저장 진행
//   'saved'   : 마지막 저장 성공
//   'error'   : 마지막 저장 실패
//   'conflict': 다른 기기가 먼저 저장 (409) — 배너에서 사용자가 고를 때까지 자동 저장 보류
const saveStatus = ref('idle');
const lastSavedAt = ref(null);
const saveError = ref('');

let saveTimer = null;
// 캐릭터별 설정 칸 — saveCharacter 의 settings 인자
const characterSettings = () => ({
  skill_configs: skillConfigs.value,
  relics: relics.value,
  damage_settings: damageSettings.value,
});
const SAVE_DEBOUNCE_MS = 2000;

watch(
  [stats, awakStones, memorials, runeword, skillConfigs, relics, damageSettings],
  () => {
    if (applyingFromCharacter) return;
    if (!activeCharacter.value) return; // 활성 캐릭터 없으면 자동 저장 X.
    // 충돌이 떠 있는 동안은 자동 저장을 보류한다 — 매번 409 만 반복되고, 사용자가 배너에서 골라야 풀린다.
    if (saveConflict.value) return;
    saveStatus.value = 'pending';
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const target = activeCharacter.value;
      if (!target) return;
      saveStatus.value = 'saving';
      saveError.value = '';
      try {
        await saveCharacter(target.name, stats.value, awakStones.value, memorials.value, runeword.value, characterSettings());
        saveStatus.value = 'saved';
        lastSavedAt.value = Date.now();
      } catch (err) {
        if (err?.conflict) {
          saveStatus.value = 'conflict';
          saveError.value = err.message;
          return;
        }
        saveStatus.value = 'error';
        saveError.value = err?.message || '저장 실패';
      }
    }, SAVE_DEBOUNCE_MS);
  },
  { deep: true },
);

// 캐릭터 목록의 "저장" 버튼 등 다른 경로에서 충돌이 나도 배너 상태를 맞춘다.
watch(saveConflict, (c) => {
  if (c) saveStatus.value = 'conflict';
});

// ── 충돌 배너 동작 ──
const conflictBusy = ref(false);

// 서버 저장본으로 화면을 바꾼다 (내 미저장 변경은 버림).
async function onConflictAdopt() {
  const c = adoptServerCharacter();
  if (c) await applyCharacterToWorkspace(c);
  saveStatus.value = 'saved';
  lastSavedAt.value = Date.now();
}

// 내 화면 내용으로 서버를 덮어쓴다 (expected_updated_at 없이 저장).
async function onConflictOverwrite() {
  const target = activeCharacter.value;
  if (!target) return;
  conflictBusy.value = true;
  saveStatus.value = 'saving';
  try {
    await saveCharacter(target.name, stats.value, awakStones.value, memorials.value, runeword.value, characterSettings(), { force: true });
    saveStatus.value = 'saved';
    lastSavedAt.value = Date.now();
  } catch (err) {
    saveStatus.value = 'error';
    saveError.value = err?.message || '저장 실패';
  } finally {
    conflictBusy.value = false;
  }
}

const conflictServerTime = computed(() => {
  const t = saveConflict.value?.serverCharacter?.updatedAt;
  return t ? new Date(t).toLocaleString() : '';
});

const savedTimeLabel = computed(() => {
  if (!lastSavedAt.value) return '';
  const d = new Date(lastSavedAt.value);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
});
</script>

<template>
  <div class="min-h-screen bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100">
    <header
      class="sticky top-0 z-10 backdrop-blur bg-white/80 dark:bg-stone-900/80 border-b border-stone-200 dark:border-stone-700 pt-[env(safe-area-inset-top)]"
    >
      <div class="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
        <div class="flex items-center gap-2 sm:gap-3 min-w-0">
          <img
            src="/assets/latale/logo-latale.png"
            alt="LaTale"
            class="h-9 sm:h-12 w-auto select-none shrink-0"
            draggable="false"
          />
          <div class="border-l border-stone-300 dark:border-stone-600 pl-2 sm:pl-3 min-w-0">
            <h1 class="text-sm sm:text-lg font-extrabold text-cyan-700 dark:text-cyan-300 leading-tight whitespace-nowrap break-keep">
              라테일 유틸리티
            </h1>
            <p class="hidden sm:block text-[11px] text-stone-500 dark:text-stone-400">
              전투력 계산기 (베타)
            </p>
          </div>
        </div>

        <!-- 우측: 저장 상태 + 인증 + 다크모드 -->
        <div class="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <!-- 자동 저장 인디케이터 — 활성 캐릭터 있을 때만 노출 -->
          <span
            v-if="activeCharacter"
            :class="[
              'hidden sm:inline text-[11px] tabular-nums whitespace-nowrap',
              saveStatus === 'error' || saveStatus === 'conflict'
                ? 'text-rose-600 dark:text-rose-400'
                : saveStatus === 'saving' || saveStatus === 'pending'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-stone-500 dark:text-stone-400',
            ]"
            :title="saveStatus === 'error' || saveStatus === 'conflict' ? saveError : (lastSavedAt ? `마지막 저장 ${new Date(lastSavedAt).toLocaleString()}` : '')"
          >
            <template v-if="saveStatus === 'pending'">⏳ 변경됨</template>
            <template v-else-if="saveStatus === 'saving'">💾 저장 중...</template>
            <template v-else-if="saveStatus === 'saved'">💾 저장됨 {{ savedTimeLabel }}</template>
            <template v-else-if="saveStatus === 'error'">⚠ 저장 실패</template>
            <template v-else-if="saveStatus === 'conflict'">⚠ 다른 기기에서 저장됨</template>
          </span>

          <template v-if="isLoggedIn">
            <span class="hidden sm:inline text-xs text-stone-600 dark:text-stone-300 max-w-[120px] truncate">
              👤 {{ authNickname }}
            </span>
            <button
              type="button"
              @click="logout"
              class="text-xs px-2 py-1 rounded ring-1 ring-stone-300 dark:ring-stone-600 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition whitespace-nowrap"
            >
              로그아웃
            </button>
          </template>
          <template v-else>
            <button
              type="button"
              @click="openAuth('login')"
              class="text-xs px-2.5 py-1 rounded bg-cyan-600 hover:bg-cyan-700 text-white font-semibold transition whitespace-nowrap"
            >
              로그인
            </button>
          </template>
          <DarkModeToggle />
        </div>
      </div>

      <!-- 탭 네비 — 보이는 탭이 1개뿐이면 (일반 유저) 탭바 자체를 숨김.
           가로 스크롤은 되지만 스크롤바는 숨기고(tab-scroll) 양끝 페이드로 "더 있음" 을 알린다. -->
      <div v-if="primaryTabs.length > 1" class="relative max-w-7xl mx-auto">
        <nav
          role="tablist"
          aria-label="기능 탭"
          class="tab-scroll relative px-2 sm:px-6 flex sm:gap-1 overflow-x-auto"
        >
          <button
            v-for="(tab, i) in primaryTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activePrimary === tab.id"
            :tabindex="activePrimary === tab.id ? 0 : -1"
            :title="tab.desc"
            @click="selectPrimary(tab)"
            @keydown="(e) => onTabKeydown(e, i, primaryTabs, selectPrimary)"
            :class="[
              'px-1.5 sm:px-4 py-2 text-xs sm:text-sm font-medium border-b-2 transition whitespace-nowrap break-keep',
              activePrimary === tab.id
                ? 'border-cyan-500 text-cyan-700 dark:text-cyan-300'
                : 'border-transparent text-stone-500 dark:text-stone-400 hover:text-stone-700 dark:hover:text-stone-200',
            ]"
          >
            <span class="sm:hidden">{{ tab.short || tab.label }}</span><span class="hidden sm:inline">{{ tab.label }}</span><span v-if="tab.group" class="ml-1 text-[10px] opacity-60">▾</span>
          </button>
        </nav>
        <div class="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-white/90 dark:from-stone-900/90 to-transparent sm:hidden"></div>
        <div class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white/90 dark:from-stone-900/90 to-transparent"></div>
      </div>
      <!-- 하위 탭 (시뮬레이터 그룹) -->
      <div v-if="subTabs.length" class="relative border-t border-stone-200/70 dark:border-stone-700/70">
        <nav
          role="tablist"
          aria-label="시뮬레이터"
          class="tab-scroll relative max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex gap-1 overflow-x-auto"
        >
          <button
            v-for="(tab, i) in subTabs"
            :key="tab.id"
            type="button"
            role="tab"
            :aria-selected="activeTab === tab.id"
            :tabindex="activeTab === tab.id ? 0 : -1"
            :title="tab.desc"
            @click="selectSub(tab)"
            @keydown="(e) => onTabKeydown(e, i, subTabs, selectSub)"
            :class="[
              'px-2.5 py-1 rounded-md text-xs font-medium transition whitespace-nowrap break-keep',
              activeTab === tab.id
                ? 'bg-cyan-50 dark:bg-cyan-900/30 text-cyan-700 dark:text-cyan-300 ring-1 ring-cyan-200 dark:ring-cyan-800'
                : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-800',
            ]"
          >
            {{ tab.label }}
          </button>
        </nav>
        <div class="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-white/90 dark:from-stone-900/90 to-transparent sm:hidden"></div>
      </div>
    </header>

    <main class="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 space-y-5">

      <!-- PWA 설치 유도 — 설치 가능 환경에서만, 닫으면 다시 안 보임 -->
      <InstallBanner />

      <!-- 공유 링크로 열린 캐릭터 안내 -->
      <div
        v-if="sharedInfo"
        class="mb-4 rounded-xl ring-1 ring-stone-200 dark:ring-stone-700 bg-white dark:bg-stone-800/60 border-l-4 border-cyan-500 px-4 py-3 flex items-start gap-3 flex-wrap"
        role="status"
      >
        <div class="min-w-0 flex-1">
          <template v-if="sharedInfo.error">
            <p class="text-sm font-semibold text-stone-900 dark:text-stone-50">공유 링크를 읽지 못했습니다</p>
            <p class="text-xs text-stone-600 dark:text-stone-300 mt-0.5">링크가 잘렸거나 형식이 다릅니다. 보낸 사람에게 다시 요청해 주세요.</p>
          </template>
          <template v-else>
            <p class="text-sm font-semibold text-stone-900 dark:text-stone-50">
              공유된 캐릭터{{ sharedInfo.name ? ` "${sharedInfo.name}"` : '' }}를 불러왔습니다
            </p>
            <p class="text-xs text-stone-600 dark:text-stone-300 mt-0.5 leading-relaxed">
              아직 저장되지 않은 상태입니다. 내 캐릭터로 두려면 오른쪽 캐릭터 패널에서 이름을 넣고 저장하세요.
              그대로 구경만 해도 됩니다.
            </p>
          </template>
        </div>
        <button
          type="button"
          @click="sharedInfo = null"
          class="h-8 px-3 rounded-lg text-xs ring-1 ring-stone-300 dark:ring-stone-600 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-700 transition shrink-0"
        >
          닫기
        </button>
      </div>

      <!-- 낙관적 잠금 충돌 배너 — 다른 기기가 먼저 저장했을 때 사용자가 고른다 -->

      <div

        v-if="saveConflict"

        class="mb-4 rounded-xl ring-1 ring-orange-300 dark:ring-orange-700/70 bg-orange-50 dark:bg-orange-900/20 px-4 py-3 flex items-start gap-3 flex-wrap"

        role="alert"

      >

        <div class="min-w-0 flex-1">

          <p class="text-sm font-semibold text-stone-900 dark:text-stone-50">다른 기기에서 먼저 저장되었습니다</p>

          <p class="text-xs text-stone-600 dark:text-stone-300 mt-0.5 leading-relaxed">

            "{{ saveConflict.serverCharacter.name }}" 의 서버 저장본({{ conflictServerTime }})이 이 화면보다 새롭습니다.

            지금 화면의 변경은 아직 저장되지 않았습니다. 어느 쪽을 남길지 골라 주세요.

          </p>

        </div>

        <div class="flex items-center gap-2 shrink-0">

          <button

            type="button"

            @click="onConflictAdopt"

            :disabled="conflictBusy"

            class="h-9 px-3 rounded-lg text-sm font-semibold bg-cyan-600 hover:bg-cyan-700 text-white shadow-sm disabled:opacity-40 transition"

          >

            서버 저장본 불러오기

          </button>

          <button

            type="button"

            @click="onConflictOverwrite"

            :disabled="conflictBusy"

            class="h-9 px-3 rounded-lg text-sm ring-1 ring-stone-300 dark:ring-stone-600 text-stone-700 dark:text-stone-200 hover:bg-white dark:hover:bg-stone-800 disabled:opacity-40 transition"

          >

            내 변경으로 덮어쓰기

          </button>

        </div>

      </div>
      <!-- ───── 탭 1: 전투력 계산 ───── -->
      <template v-if="activeTab === 'calc'">
        <!-- 빈 상태 온보딩 — 예시 데이터 체험 -->
        <div
          v-if="showOnboarding"
          class="rounded-xl ring-1 ring-stone-200 dark:ring-stone-700 bg-white dark:bg-stone-800/60 border-l-4 border-cyan-500 px-5 py-4 flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-stone-700 dark:text-stone-200">
            게임 <strong>T창(능력치 세부정보)</strong>의 숫자를 그대로 옮겨 적으면 전투력이 계산됩니다.
          </p>
          <button
            type="button"
            @click="loadSampleStats"
            class="shrink-0 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white text-sm font-semibold px-4 py-2 transition"
          >
            예시 데이터 불러오기
          </button>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5">
          <!-- 좌측: 입력 + 비교 + 결과 — 섹션별 아코디언 (열림 상태 localStorage 유지) -->
          <div class="space-y-4">
            <CollapsibleSection id="statInput" title="⚔️ 캐릭터 T창 정보">
              <StatInputForm v-model="stats" :battle-power="battlePower" :show-penetration="canSeeRestricted" />
            </CollapsibleSection>

            <CollapsibleSection id="efficiency" title="⚡ 효율 분석" :default-open="false">
              <EfficiencyPanel :stats="panelStats" mode="efficiency" />
            </CollapsibleSection>

            <CollapsibleSection id="targetBp" title="🎯 목표 전투력까지" :default-open="false">
              <TargetBpPanel :stats="panelStats" />
            </CollapsibleSection>

            <CollapsibleSection id="awakening" title="💎 각성석 종합 환산" :default-open="false">
              <EfficiencyPanel :stats="panelStats" mode="awakening" v-model:awak-stones="awakStones" />
            </CollapsibleSection>

            <!-- 보유 메모리얼·스펙업 방향 — 메모리얼/각성석 확률표(외부 자료) 의존이라 시뮬 탭과 같은 게이트 -->
            <CollapsibleSection v-if="canSeeRestricted" id="memorialLoadout" title="🎲 메모리얼 보유 현황" :default-open="false">
              <MemorialLoadoutPanel :stats="panelStats" v-model:memorials="memorials" />
            </CollapsibleSection>

            <CollapsibleSection v-if="canSeeRestricted" id="runewordLoadout" title="🔮 룬워드 장착 현황" :default-open="false">
              <RuneWordLoadoutPanel :stats="panelStats" v-model:runeword="runeword" />
            </CollapsibleSection>

            <CollapsibleSection v-if="canSeeRestricted" id="specupAdvisor" title="📈 스펙업 방향 — 어떤 내실부터 굴릴까" :default-open="false">
              <SpecupAdvisorPanel :stats="panelStats" :awak-stones="awakStones" :memorials="memorials" :runeword="runeword" />
            </CollapsibleSection>

            <CollapsibleSection id="relicActive" title="🗿 성물 발동 시뮬" :default-open="false">
              <RelicActivePanel v-model:relics="relics" :stats="panelStats" :has-character="!!activeCharacter" />
            </CollapsibleSection>

            <CollapsibleSection id="equipCompare" title="🛡️ 장비 비교" :default-open="false">
              <div class="space-y-4">
                <EquipmentCompare
                  :stats="panelStats"
                  v-model:old-equip="oldEquip"
                  v-model:new-equip="newEquip"
                  @reset="resetEquipment"
                />
                <ResultDisplay :result="result" :type="stats.type" />
                <EquipCandidateRanking :stats="panelStats" :old-equip="oldEquip" v-model:new-equip="newEquip" />
              </div>
            </CollapsibleSection>
          </div>

          <!-- 우측: 캐릭터 -->
          <aside class="space-y-4">
            <CollapsibleSection id="characters" title="👥 캐릭터">
              <CharacterList
                :current-stats="stats"
                :current-awak-stones="awakStones"
                :current-memorials="memorials"
                :current-runeword="runeword"
              />
            </CollapsibleSection>
            <CollapsibleSection id="growth" title="📈 성장 기록">
              <GrowthPanel :character="activeCharacter" :current-stats="stats" />
            </CollapsibleSection>
            <CollapsibleSection id="characterCompare" title="⚖️ 캐릭터 비교" :default-open="false">
              <CharacterCompare :current-stats="stats" />
            </CollapsibleSection>
          </aside>
        </div>
      </template>

      <!-- ───── 탭 2: 메모리얼 시뮬 ───── -->
      <template v-else-if="activeTab === 'memorial'">
        <MemorialSimulator :stats="stats" />
      </template>

      <!-- ───── 탭 3: 인챈트 시뮬 ───── -->
      <template v-else-if="activeTab === 'enchant'">
        <EnchantSimulator />
      </template>

      <!-- ───── (보류) 탭 4: 대미지 예측 — DB 작업 후 복귀 예정 ───── -->
      <!--
      <template v-else-if="activeTab === 'damage'">
        <DamagePredict v-model:stats="stats" />
      </template>
      -->

      <!-- ───── (보류) 기존 성물 환산기 ───── -->
      <!--
      <template v-else-if="activeTab === 'relic'">
        <RelicSimulator />
      </template>
      -->

      <!-- ───── 탭 5: 성물 뽑기 시뮬 (신규) ───── -->
      <template v-else-if="activeTab === 'relicGacha'">
        <RelicGachaSimulator />
      </template>

      <!-- ───── 탭 6: 각성석 시뮬 ───── -->
      <template v-else-if="activeTab === 'awakening'">
        <AwakeningSimulator :stats="stats" />
      </template>

      <!-- ───── 탭 7: 아이템 각성 시뮬 ───── -->
      <template v-else-if="activeTab === 'itemAwakening'">
        <ItemAwakeningSimulator :stats="stats" />
      </template>

      <!-- ───── 탭 8: 룬워드 시뮬 ───── -->
      <template v-else-if="activeTab === 'runeword'">
        <RuneWordSimulator />
      </template>

      <!-- ───── 탭: 대미지 계산 ───── -->
      <template v-else-if="activeTab === 'damage'">
        <DamageCalc
          v-model:skill-configs="skillConfigs"
          v-model:damage-settings="damageSettings"
          :stats="stats"
          :has-character="!!activeCharacter"
        />
      </template>

      <!-- ───── 탭 9: 어드벤처 ───── -->
      <template v-else-if="activeTab === 'adventure'">
        <AdventureView />
      </template>

      <!-- ───── 탭 9: 어드벤처 빠른보기 ───── -->
      <template v-else-if="activeTab === 'adventureQuick'">
        <AdventureQuickView />
      </template>

      <!-- ───── 어드벤처 AI (관리자 전용) ───── -->
      <template v-else-if="activeTab === 'adventureAi'">
        <AdventureAi />
      </template>

      <!-- ───── 캐릭터 변경 이력 (관리자 전용) ───── -->
      <template v-else-if="activeTab === 'history'">
        <ChangeHistory />
      </template>

      <footer class="pt-4 text-center text-xs text-stone-400 dark:text-stone-500">
        <p>비공식 팬 도구 · 라테일은 액토즈소프트(Actoz Soft)의 IP입니다.</p>
      </footer>
    </main>

    <!-- 하단 고정 전투력 요약 바 — 전투력 계산 탭에서만 -->
    <BpSummaryBar v-if="activeTab === 'calc'" :stats="stats" :result="result" />

    <AuthModal v-model="authModalOpen" :initial-step="authModalInitialStep" />
    <MigrationModal
      v-model="migrationOpen"
      :local-characters="migrationLocalChars"
      @confirm="onMigrationConfirm"
    />
  </div>
</template>

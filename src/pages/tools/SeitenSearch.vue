<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { SEITEN_COST_LABELS, SEITEN_SOURCE_LABELS, SEITEN_STATUS_CHIPS, judgeAvailability } from '@/domain/listing/seitenGroups';
import { formatDateFromSec } from '@/utils/textFormat';
import { getNowSec } from '@/utils/clock';
import { useGameStore } from '@/store/gameStore';

const NOW_TICK_MS = 60_000;

const nowSec = ref(getNowSec());
const nowTimer = setInterval(() => {
  nowSec.value = getNowSec();
}, NOW_TICK_MS);

const gameStore = useGameStore();

const isSeitenLoading = computed(() => gameStore.views.seitenList === undefined);
const isSeitenMissing = computed(() => gameStore.views.seitenList === null);
const seitenGroups = computed(() =>
  (gameStore.views.seitenList ?? []).flatMap((group) => {
    const status = judgeAvailability(nowSec.value, group.start, group.end);
    if (status === 'ended') return [];
    return [{ ...group, statusChip: SEITEN_STATUS_CHIPS[status] }];
  }),
);

onBeforeUnmount(() => clearInterval(nowTimer));

void gameStore.ensureView('seitenList');
</script>

<template>
  <v-card>
    <v-card-title>📜 聖典サーチ</v-card-title>
    <v-card-text>
      <v-skeleton-loader v-if="isSeitenLoading" type="list-item@3" />
      <v-alert v-if="isSeitenMissing" type="info">
        ゲームデータが未取得です。先にキャラ・バトルデータを取得してください（バトルデータ: battle_main / battle_event）。
      </v-alert>
      <v-alert v-if="gameStore.views.seitenList && !seitenGroups.length" type="success">
        今取得できる聖典ステージのあるダンジョンはありません（対象キャラが全員カンスト、または取得先が終了済み）。
      </v-alert>

      <v-expansion-panels v-if="seitenGroups.length" variant="accordion" multiple>
        <v-expansion-panel v-for="d in seitenGroups" :key="d.key">
          <v-expansion-panel-title>
            <span class="d-flex align-center ga-2 flex-wrap">
              <v-chip size="x-small" variant="tonal">{{ SEITEN_SOURCE_LABELS[d.src] }}</v-chip>
              <v-chip v-if="d.statusChip" :color="d.statusChip.color" size="x-small" variant="flat">{{ d.statusChip.label }}</v-chip>
              <span class="font-weight-medium">{{ d.name }}</span>
              <v-chip v-if="d.end" color="warning" size="x-small" variant="flat" title="取得期限">〜{{ formatDateFromSec(d.end) }}</v-chip>
              <span class="text-body-small text-medium-emphasis">{{ d.charas.length }}キャラ</span>
            </span>
          </v-expansion-panel-title>
          <v-expansion-panel-text>
            <ul class="plain-list">
              <li v-for="c in d.charas" :key="c.charaId" class="mb-2">
                <div class="d-flex align-center ga-2">
                  <span class="text-body-medium font-weight-medium">{{ c.name }}</span>
                  <span v-if="c.stars" class="text-amber" :title="`現レアリティ${c.stars.current}/${c.stars.max}`">{{
                    '★'.repeat(c.stars.current) + '☆'.repeat(c.stars.empty)
                  }}</span>
                  <v-chip v-if="!c.stars" color="purple" size="x-small" variant="flat">未開放</v-chip>
                  <v-chip size="x-small" variant="tonal" :title="`聖典の所持数／${SEITEN_COST_LABELS[c.cost.kind].need}${c.cost.seiten}`">
                    聖典{{ c.ownedSeiten }}/{{ c.cost.seiten }}
                  </v-chip>
                  <v-chip v-if="c.isCostCovered" color="success" size="x-small" variant="flat">{{ SEITEN_COST_LABELS[c.cost.kind].ready }}</v-chip>
                </div>
                <p class="text-body-small text-medium-emphasis ms-3">{{ c.stages.join(' / ') }}</p>
              </li>
            </ul>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
    </v-card-text>
  </v-card>
</template>

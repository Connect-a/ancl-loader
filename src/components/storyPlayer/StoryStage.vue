<script setup lang="ts">
import { computed, shallowReactive, watchPostEffect } from 'vue';
import {
  getCharaBoxStyle,
  getCharaImageStyle,
  getSlideStyle,
  getJumpStyle,
  getShakeStyle,
  getEmoticonStyle,
  getBgStyle,
  getZoomLayerStyle,
} from '@/components/storyPlayer/stageLayout';
import { createDefaultEmoticon } from '@/domain/playback/storyElement';
import type { StageApi } from '@/components/storyPlayer/createStageState';
import { ignoreAbortError } from '@/utils/errorUtils';

const props = defineProps<{
  stage: StageApi;
  movieUrls: ReadonlyArray<string>;
  hasVideoControls: boolean;
}>();

const videoEls = shallowReactive(new Map<string, HTMLVideoElement>());
let playingVideo: HTMLVideoElement | null = null;

const slotPairs = computed(() =>
  props.stage.charaSlots.map((slot, i) => ({ slot, emoticon: props.stage.emoticonSlots[i] ?? createDefaultEmoticon() })),
);
const videoUrls = computed<ReadonlyArray<string>>(() => {
  const active = props.stage.activeMovieUrl;
  if (active === null || props.movieUrls.includes(active)) return props.movieUrls;
  return [...props.movieUrls, active];
});

const getActiveVideoElement = (): HTMLVideoElement | null => {
  const url = props.stage.activeMovieUrl;
  if (!url) return null;
  return videoEls.get(url) ?? null;
};
const stopClickWhenControls = (e: Event) => {
  if (props.hasVideoControls) e.stopPropagation();
};
const playFromStart = (video: HTMLVideoElement) => {
  video.currentTime = 0;
  video.play().catch(ignoreAbortError);
};
const setVideoElement = (url: string, el: unknown) => {
  if (el instanceof HTMLVideoElement) videoEls.set(url, el);
  else videoEls.delete(url);
};

watchPostEffect(() => {
  const next = getActiveVideoElement();
  if (next === playingVideo) return;
  playingVideo?.pause();
  playingVideo = next;
  if (next) playFromStart(next);
});
</script>

<template>
  <div class="story-stage">
    <div class="story-viewport">
      <div class="story-shake-layer" :style="getShakeStyle(stage.bgMotion, stage.effectSeq)">
        <div class="story-zoom-layer" :style="getZoomLayerStyle(stage.stageZoom)">
          <div v-show="!stage.hasMovie" class="story-bg" :style="getBgStyle(stage.activeBgUrl, stage.isSceneBg)"></div>

          <template v-for="(pair, i) in slotPairs" :key="i">
            <div
              v-show="pair.slot.isVisible && pair.slot.url"
              class="story-chara"
              :style="[getCharaBoxStyle(pair.slot), getSlideStyle(pair.slot, stage.effectSeq)]"
            >
              <div :style="getJumpStyle(pair.slot, stage.effectSeq)">
                <img
                  :src="pair.slot.url ?? undefined"
                  class="story-chara-img"
                  :style="[getCharaImageStyle(pair.slot), getShakeStyle(pair.slot.effect, stage.effectSeq)]"
                />
              </div>
            </div>
            <img
              v-show="pair.slot.isVisible && pair.emoticon.url"
              :src="pair.emoticon.url ?? undefined"
              class="story-emoticon"
              :style="getEmoticonStyle(pair.slot, pair.emoticon)"
            />
          </template>

          <video
            v-for="url in videoUrls"
            :key="url"
            :ref="(el) => setVideoElement(url, el)"
            :src="url"
            preload="auto"
            loop
            :controls="hasVideoControls"
            class="story-movie"
            :class="{ 'movie-active': url === stage.activeMovieUrl }"
            @click="stopClickWhenControls"
          />

          <p v-if="stage.activeMovie.kind === 'failed'" role="alert" class="story-movie-error">
            動画を再生できません: {{ stage.activeMovie.message }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@layer app-components {
  :is(.story-stage, .story-shake-layer, .story-zoom-layer, .story-bg, .story-movie, .story-movie-error) {
    position: absolute;
    inset: 0;
  }

  .story-stage {
    --stage-w: 1280px;
    --stage-h: 720px;
    container-type: size;
  }

  .story-viewport {
    position: absolute;
    inset: 50% auto auto 50%;
    width: var(--stage-w);
    height: var(--stage-h);
    --scale: min(100cqw / var(--stage-w), 100cqh / var(--stage-h));
    translate: -50% -50%;
    transform: scale(var(--scale));
    overflow: hidden;
  }

  .story-zoom-layer {
    transform-origin: 0 0;
    transition: transform 0.5s ease;
  }

  .story-bg {
    background-size: cover;
    background-position: center;
    background-repeat: no-repeat;
    transition: background-image 0.5s ease;
  }

  .story-chara {
    position: absolute;
    width: max-content;
    height: max-content;
    pointer-events: none;
    z-index: 1;
  }

  .story-chara-img {
    display: block;
  }

  .story-emoticon {
    position: absolute;
    height: auto;
    pointer-events: none;
    z-index: 1;
  }

  .story-movie {
    width: 100%;
    height: 100%;
    object-fit: cover;
    z-index: 3;
    opacity: 0;
    transition: opacity 0.4s ease;
  }
  .movie-active {
    opacity: 1;
    z-index: 4;
  }

  .story-movie-error {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: rgb(0 0 0 / 0.85);
    color: #fff;
    font-size: 28px;
    text-align: center;
    z-index: 4;
  }
}
</style>

<!-- NOTE: keyframes名をstageLayout.tsが参照するため、scopedにしない。 -->
<style>
@layer app-components {
  @keyframes slot-slide-a {
    from {
      translate: var(--from-x) var(--from-y);
      opacity: var(--from-opacity);
    }
    to {
      translate: var(--to-x) var(--to-y);
      opacity: var(--to-opacity);
    }
  }
  @keyframes slot-slide-b {
    from {
      translate: var(--from-x) var(--from-y);
      opacity: var(--from-opacity);
    }
    to {
      translate: var(--to-x) var(--to-y);
      opacity: var(--to-opacity);
    }
  }
  @keyframes slot-jump-a {
    0%,
    33.333%,
    66.667% {
      translate: 0 0;
      animation-timing-function: cubic-bezier(0.333, 0.667, 0.667, 1);
    }
    16.667%,
    50%,
    83.333% {
      translate: 0 var(--jump-y);
      animation-timing-function: cubic-bezier(0.333, 0, 0.667, 0.333);
    }
    100% {
      translate: 0 0;
    }
  }
  @keyframes slot-jump-b {
    0%,
    33.333%,
    66.667% {
      translate: 0 0;
      animation-timing-function: cubic-bezier(0.333, 0.667, 0.667, 1);
    }
    16.667%,
    50%,
    83.333% {
      translate: 0 var(--jump-y);
      animation-timing-function: cubic-bezier(0.333, 0, 0.667, 0.333);
    }
    100% {
      translate: 0 0;
    }
  }
  @keyframes slot-shake-a {
    0% {
      translate: 0 0;
      animation-timing-function: cubic-bezier(0.165, 0.84, 0.44, 1);
    }
    50% {
      translate: var(--shake-x) var(--shake-y);
      animation-timing-function: cubic-bezier(0.165, 0.84, 0.44, 1);
    }
    100% {
      translate: calc(var(--shake-x) * -1) calc(var(--shake-y) * -1);
    }
  }
  @keyframes slot-shake-b {
    0% {
      translate: 0 0;
      animation-timing-function: cubic-bezier(0.165, 0.84, 0.44, 1);
    }
    50% {
      translate: var(--shake-x) var(--shake-y);
      animation-timing-function: cubic-bezier(0.165, 0.84, 0.44, 1);
    }
    100% {
      translate: calc(var(--shake-x) * -1) calc(var(--shake-y) * -1);
    }
  }
}
</style>

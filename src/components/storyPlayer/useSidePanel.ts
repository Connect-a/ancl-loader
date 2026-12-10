import { ref, shallowRef, computed, reactive, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { toErrorMessage } from '@/utils/errorUtils';
import type { Resolver } from '@/domain/playback/assetResolver';
import { getAssetKey, getAssetBasename, type Asset } from '@/domain/playback/storyAsset';
import type { EntryManifest } from '@/domain/playback/entryManifest';
import { usePlayerSettingsStore } from '@/store/settingsStore';
import { isSideTab, type SideTab } from '@/repository/playerSettings';
import { GRAVURE_IMAGE_PREFIX, SECOND_GRAVURE_MERGE_PREFIX, STANDING_BODY_IMAGE, STANDING_IMAGE_PREFIX } from '@/repository/gameServer/assetUrls';
import { parseMergedCharaImageFile } from '@/repository/home/zipLayout';

type SideImageCategories = Readonly<Record<SideTab, ReadonlyArray<Asset>>>;
type SideImage = { kind: 'none' } | { kind: 'loaded'; url: string } | { kind: 'failed'; message: string };

type PointerDragHandlers = {
  onMove: (ev: PointerEvent) => void;
  onEnd?: () => void;
};

type SidePanelDeps = {
  resolver: Resolver;
  manifest: EntryManifest;
};

export type SidePanelApi = ReturnType<typeof useSidePanel>;

const MIN_RATIO = 0.1;
const MAX_RATIO = 0.8;

const MERGED_IMAGE_TABS: Readonly<Record<string, SideTab>> = {
  [STANDING_IMAGE_PREFIX]: 'standing',
  [GRAVURE_IMAGE_PREFIX]: 'gravure',
  [SECOND_GRAVURE_MERGE_PREFIX]: 'gravure',
};

const resolveSideTab = (basename: string): SideTab => {
  const merged = parseMergedCharaImageFile(basename);
  if (merged) return MERGED_IMAGE_TABS[merged.prefix] ?? 'other';
  if (/sd_\d+\.png$/.test(basename)) return 'sd';
  if (/st_\d+\.png$/.test(basename) && !basename.endsWith(STANDING_BODY_IMAGE)) return 'standing';
  if (basename.includes(`${GRAVURE_IMAGE_PREFIX}_`)) return 'gravure';
  return 'other';
};

const classifyImages = (imgs: ReadonlyArray<Asset>): SideImageCategories => {
  const result: Record<SideTab, Array<Asset>> = { sd: [], standing: [], gravure: [], other: [] };
  for (const asset of imgs) result[resolveSideTab(getAssetBasename(asset))].push(asset);
  return result;
};

export const trackPointerDrag = (e: PointerEvent, { onMove, onEnd }: PointerDragHandlers): void => {
  const target = e.currentTarget;
  if (!(target instanceof HTMLElement)) return;
  target.setPointerCapture(e.pointerId);
  const stop = () => {
    target.removeEventListener('pointermove', onMove);
    target.removeEventListener('pointerup', stop);
    target.removeEventListener('pointercancel', stop);
    onEnd?.();
  };
  target.addEventListener('pointermove', onMove);
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
};

export const useSidePanel = ({ resolver, manifest }: SidePanelDeps) => {
  const {
    isSidePanelOpen: isOpen,
    sidePanelRatio: ratio,
    sidePanelTab: tab,
    isSidePanelVertical: isVertical,
    isSidePanelOriginalSize: isOriginalSize,
  } = storeToRefs(usePlayerSettingsStore());
  const categories: SideImageCategories = classifyImages(manifest.images);
  const isDragging = ref(false);
  const userPickedKey = ref('');
  const image = shallowRef<SideImage>({ kind: 'none' });
  let imageLoadSeq = 0;

  const currentImages = computed(() => categories[tab.value]);
  const imageSelectItems = computed(() => currentImages.value.map((a) => ({ title: getAssetBasename(a), value: getAssetKey(a) })));

  const selectedAsset = computed((): Asset | null => {
    const current = currentImages.value;
    const picked = userPickedKey.value ? current.find((a) => getAssetKey(a) === userPickedKey.value) : null;
    return picked ?? current[0] ?? null;
  });
  const selectedKey = computed(() => (selectedAsset.value ? getAssetKey(selectedAsset.value) : ''));
  const selectedIndex = computed(() => (selectedAsset.value ? currentImages.value.findIndex((a) => a === selectedAsset.value) : -1));
  const hasPrevImage = computed(() => selectedIndex.value > 0);
  const hasNextImage = computed(() => selectedIndex.value >= 0 && selectedIndex.value < currentImages.value.length - 1);

  const loadImage = async (asset: Asset | null): Promise<SideImage> => {
    if (!asset) return { kind: 'none' };
    try {
      const url = await resolver.resolve(asset);
      if (url === null) return { kind: 'none' };
      return { kind: 'loaded', url };
    } catch (e: unknown) {
      return { kind: 'failed', message: toErrorMessage(e) };
    }
  };
  const showImage = async (asset: Asset | null) => {
    const seq = ++imageLoadSeq;
    const next = await loadImage(asset);
    if (seq === imageLoadSeq) image.value = next;
  };
  const reloadImage = () => {
    if (isOpen.value) void showImage(selectedAsset.value);
  };
  const toggle = () => {
    isOpen.value = !isOpen.value;
  };
  const changeTab = (next: string) => {
    if (!isSideTab(next)) return;
    tab.value = next;
  };
  const toggleOrientation = () => {
    isVertical.value = !isVertical.value;
  };
  const toggleOriginalSize = () => {
    isOriginalSize.value = !isOriginalSize.value;
  };
  const selectImage = (key: string) => {
    userPickedKey.value = key;
  };
  const stepImage = (delta: number) => {
    const next = currentImages.value[selectedIndex.value + delta];
    if (next) userPickedKey.value = getAssetKey(next);
  };
  const showPrevImage = () => stepImage(-1);
  const showNextImage = () => stepImage(1);

  const startResize = (e: PointerEvent) => {
    const target = e.currentTarget;
    if (!(target instanceof HTMLElement)) return;
    e.preventDefault();
    isDragging.value = true;
    const isVerticalAtStart = isVertical.value;
    const start = isVerticalAtStart ? e.clientY : e.clientX;
    const startRatio = ratio.value;
    const size = (isVerticalAtStart ? target.parentElement?.clientHeight : target.parentElement?.clientWidth) ?? 1;
    trackPointerDrag(e, {
      onMove: (ev) => {
        const delta = ((isVerticalAtStart ? ev.clientY : ev.clientX) - start) / size;
        const newRatio = isVerticalAtStart ? startRatio + delta : startRatio - delta;
        ratio.value = Math.max(MIN_RATIO, Math.min(MAX_RATIO, newRatio));
      },
      onEnd: () => {
        isDragging.value = false;
      },
    });
  };

  watch(
    [selectedAsset, isOpen],
    ([asset, isPanelOpen]) => {
      if (isPanelOpen) void showImage(asset);
    },
    { immediate: true },
  );

  return reactive({
    isOpen,
    ratio,
    tab,
    isVertical,
    isDragging,
    isOriginalSize,
    currentImages,
    imageSelectItems,
    selectedImageKey: selectedKey,
    hasPrevImage,
    hasNextImage,
    image,
    toggle,
    changeTab,
    toggleOrientation,
    toggleOriginalSize,
    selectImage,
    showPrevImage,
    showNextImage,
    startResize,
    reloadImage,
  });
};

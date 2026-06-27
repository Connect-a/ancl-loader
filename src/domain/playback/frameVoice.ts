import { assets, type Asset } from '@/domain/playback/storyAsset';
import { getStoryVoiceText, isNoVoice, isUnsetId, type NormalizedStoryElement } from '@/domain/playback/storyElement';

export type FrameVoice = { eventVoice: Asset | null; charaVoice: Asset | null; text: string; speaker: string };
export type SpeakerEntry = { key: string; label: string };

const CIRCLED_NUMBERS = '①②③④⑤⑥⑦⑧';

const PROTAGONIST_SPEAKER = 'あなた';

const getEventVoice = (el: NormalizedStoryElement, eventId: string): Asset | null => {
  const text = getStoryVoiceText(el);
  if (!text) return null;
  return assets.createStoryVoice(eventId, text);
};

export const getCharaVoice = (el: NormalizedStoryElement): Asset | null => {
  const slot = el.slots.find((s) => !isNoVoice(s.charaVoiceId));
  return slot && !isUnsetId(slot.imgId) ? assets.createCharaVoice(slot.imgId, slot.charaVoiceId) : null;
};

export const buildFrameVoices = (
  elements: ReadonlyArray<NormalizedStoryElement>,
  eventId: string,
): { voices: Array<FrameVoice>; speakers: Array<string> } => {
  const voices = new Array<FrameVoice>();
  const seen = new Set<string>();
  const speakers = new Array<string>();
  for (const el of elements) {
    if (el.speaker && !seen.has(el.speaker)) {
      seen.add(el.speaker);
      speakers.push(el.speaker);
    }
    voices.push({
      eventVoice: getEventVoice(el, eventId),
      charaVoice: getCharaVoice(el),
      text: el.text,
      speaker: el.speaker,
    });
  }
  return { voices, speakers };
};

export const buildSpeakerEntries = (speakers: ReadonlyArray<string>): Array<SpeakerEntry> => {
  const head: Array<SpeakerEntry> = [{ key: '', label: '地の文' }];
  const charaEntries = new Array<SpeakerEntry>();
  let charaIndex = 0;
  for (const spk of speakers) {
    if (spk === PROTAGONIST_SPEAKER) {
      head.push({ key: spk, label: PROTAGONIST_SPEAKER });
    } else {
      charaIndex++;
      charaEntries.push({
        key: spk,
        label: `キャラ${CIRCLED_NUMBERS[charaIndex - 1] ?? charaIndex}（${spk}）`,
      });
    }
  }
  return [...head, ...charaEntries];
};

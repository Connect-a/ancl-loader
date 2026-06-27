import { eventAssets } from '@/repository/gameServer/assetUrls';
import { fetchGameAsset } from '@/repository/gameServer/serverClient';

type AsmrPageFiles = { voiceFiles: Array<string>; imageFiles: Array<string> };

const VOICE_FILE_RE = /\/voice\/(.+?\.m4a)/g;
const IMAGE_FILE_RE = /\/image\/(.+?\.jpg)/g;

const listDistinctFiles = (html: string, re: RegExp): Array<string> => [...new Set([...html.matchAll(re)].map((m) => m[1]!))];

export const listAsmrPageFiles = (html: string): AsmrPageFiles => ({
  voiceFiles: listDistinctFiles(html, VOICE_FILE_RE),
  imageFiles: listDistinctFiles(html, IMAGE_FILE_RE),
});

export const fetchAsmrSampleVoiceUrl = async (sampleId: string): Promise<string> => {
  const result = await fetchGameAsset(eventAssets.getAsmrHtmlUrl(sampleId));
  if (result.kind === 'notFound') throw new Error('サンプルのページがありません。');
  if (result.kind === 'failed') throw new Error('サンプルのページを取得できません。');
  const [voiceFile] = listAsmrPageFiles(await result.blob.text()).voiceFiles;
  if (!voiceFile) throw new Error('サンプルのページに音声ファイルがありません。');
  return eventAssets.getVoiceUrl(sampleId, voiceFile);
};

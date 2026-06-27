import { createTimeoutSignal } from '@/utils/asyncControl';
import { toErrorMessage, type OkWithOrFailure } from '@/utils/errorUtils';
import type { VoicevoxParams } from '@/repository/playerSettings';

export type VoicevoxStyle = { title: string; value: number };

type VoicevoxSynthesisRequest = {
  baseUrl: string;
  text: string;
  styleId: number;
  params: VoicevoxParams;
  signal: AbortSignal;
};

type VoicevoxConnectResult = OkWithOrFailure<{ styles: Array<VoicevoxStyle> }>;

const CONNECT_TIMEOUT_MS = 10_000;
const SYNTHESIS_TIMEOUT_MS = 60_000;

const normalizeBaseUrl = (url: string) => url.replace(/\/+$/, '');

export const getVoicevoxSettingUrl = (baseUrl: string): string => `${normalizeBaseUrl(baseUrl)}/setting`;

export const synthesizeWithVoicevox = async ({
  baseUrl,
  text,
  styleId,
  params,
  signal: abortSignal,
}: VoicevoxSynthesisRequest): Promise<Blob | null> => {
  const base = normalizeBaseUrl(baseUrl);
  if (!base) return null;
  const signal = createTimeoutSignal(SYNTHESIS_TIMEOUT_MS, abortSignal);

  const queryRes = await fetch(`${base}/audio_query?text=${encodeURIComponent(text)}&speaker=${styleId}`, {
    method: 'POST',
    signal,
  });
  if (!queryRes.ok) throw new Error(`VOICEVOXの読み解析に失敗 (HTTP ${queryRes.status})`);
  const query = (await queryRes.json()) as Record<string, unknown>;

  const synthRes = await fetch(`${base}/synthesis?speaker=${styleId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...query, ...params }),
    signal,
  });
  if (!synthRes.ok) throw new Error(`VOICEVOXの音声合成に失敗 (HTTP ${synthRes.status})`);

  return synthRes.blob();
};

export const connectVoicevox = async (baseUrl: string, abortSignal: AbortSignal): Promise<VoicevoxConnectResult> => {
  const base = normalizeBaseUrl(baseUrl);
  const signal = createTimeoutSignal(CONNECT_TIMEOUT_MS, abortSignal);
  try {
    const [vRes, sRes] = await Promise.all([fetch(`${base}/version`, { signal }), fetch(`${base}/speakers`, { signal })]);
    if (!vRes.ok) return { ok: false, message: `サーバーエラー (HTTP ${vRes.status})` };
    if (!sRes.ok) return { ok: false, message: `話者一覧の取得に失敗 (HTTP ${sRes.status})` };

    const list = (await sRes.json()) as Array<{ name: string; styles: Array<{ name: string; id: number }> }>;
    const styles: Array<VoicevoxStyle> = list.flatMap((s) => s.styles.map((st) => ({ title: `${s.name} (${st.name})`, value: st.id })));
    return { ok: true, styles };
  } catch (e: unknown) {
    return { ok: false, message: `接続できません — VOICEVOXが起動しているか確認してください: ${toErrorMessage(e)}` };
  }
};

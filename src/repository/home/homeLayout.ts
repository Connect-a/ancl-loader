import { toSafeFileName } from '@/utils/textFormat';
import type { CharaSkill } from '@/repository/gameData/gameTypes';

export type ContentKind = (typeof CONTENT_KINDS)[number];

export type ZipCompleteness = 'complete' | 'incomplete' | 'broken';

export type ZipLocation = { subDir: string; filename: string };

type ZipPlacement = { location: ZipLocation; supersededDirs: Array<string>; isSuperseded: (candidate: ZipLocation) => boolean };

type ContentSubject =
  | { kind: 'chara'; id: string; name: string }
  | { kind: 'event'; id: string; name: string }
  | { kind: 'main'; id: string; chapter: string; name: string }
  | { kind: 'asmr'; id: string; name: string };

export type ZipSubject =
  | ContentSubject
  | { kind: 'storyCharaArchive' }
  | { kind: 'guest'; id: string; name: string }
  | { kind: 'enemies'; date: string }
  | { kind: 'radio'; date: string };

export type ZipIdentity =
  | { kind: 'chara'; id: string }
  | { kind: 'event'; id: string }
  | { kind: 'main'; id: string; chapter: string }
  | { kind: 'asmr'; id: string }
  | { kind: 'storyCharaArchive' }
  | { kind: 'guest'; id: string }
  | { kind: 'enemies'; date: string }
  | { kind: 'radio'; date: string };

export type HomeZipCategory = ContentKind;

export type HomeZipIdentity = Extract<ZipIdentity, { kind: HomeZipCategory | 'guest' }>;

export type ParsedZipName = { identity: ZipIdentity; completeness: ZipCompleteness; displayName: string };

type SavedCompletenessByIdentity = ReadonlyMap<string, ReadonlySet<ZipCompleteness>>;

type ZipNameParts = { head: string; tail: string; completeness: ZipCompleteness };

type HomeZipRankInput = { identity: HomeZipIdentity; completeness: ZipCompleteness };

export type SharedDataFileName = (typeof SHARED_DATA_FILE)[keyof typeof SHARED_DATA_FILE];

export type CharaSkillSharedJson = { capturedAt: string; chara_skill: Record<string, CharaSkill> };

const CONTENT_KINDS = ['chara', 'main', 'event', 'asmr'] as const;

export const HOME_DIR = {
  chara: '_キャラ',
  charaFlawed: '_キャラ（未開放あり）',
  shared: '_共有リソース',
  guest: '_ストーリーゲストキャラ',
  event: '_イベント',
  main: '_メイン',
  asmr: '_ASMR',
  storyCharaArchive: '_ストーリーキャラクター',
  enemies: '_エネミー',
  radio: '_ラジオ',
  thumbnail: '.thumbnails',
} as const;

export const INDEXED_DIRS: ReadonlyArray<string> = [
  HOME_DIR.chara,
  HOME_DIR.charaFlawed,
  HOME_DIR.guest,
  HOME_DIR.event,
  HOME_DIR.main,
  HOME_DIR.asmr,
];

export const INDIVIDUAL_CHARA_DIRS: ReadonlyArray<string> = [HOME_DIR.chara, HOME_DIR.charaFlawed];

export const SHARED_DATA_FILE = { charaSkill: 'chara_skill.json' } as const;

const ZIP_PREFIX = 'エンクリ_';
export const COMPLETENESS_LABELS: Record<ZipCompleteness, string> = { complete: '保存済み', incomplete: '未完', broken: '破損' };
const INCOMPLETE_MARK = `_(${COMPLETENESS_LABELS.incomplete})`;
const BROKEN_MARK = `_(${COMPLETENESS_LABELS.broken})`;
const COMPLETENESS_MARK: Record<ZipCompleteness, string> = { complete: '', incomplete: INCOMPLETE_MARK, broken: BROKEN_MARK };
const STORY_CHARA_ARCHIVE_LABEL = 'ストーリーキャラクター';
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const COMPLETENESS_MARK_SOURCE = [INCOMPLETE_MARK, BROKEN_MARK].map(escapeRegExp).join('|');
// NOTE: 名前に`_`区切りの部分を持たないため、ZIP_NAME_PATTERNには合わない。
const STORY_CHARA_ARCHIVE_NAME_PATTERN = new RegExp(`^${ZIP_PREFIX}${STORY_CHARA_ARCHIVE_LABEL}(${COMPLETENESS_MARK_SOURCE})?\\.zip$`);
const ZIP_NAME_PATTERN = new RegExp(`^${ZIP_PREFIX}([^_]+)_(.+?)(${COMPLETENESS_MARK_SOURCE})?\\.zip$`);
const SECTION_ID_AND_NAME_PATTERN = /^([^_]+)_(.+)$/;
const EVENT_LABEL = 'イベントストーリー';
const MAIN_LABEL = 'メインストーリー';
const ASMR_LABEL = 'ASMR';
const ENEMIES_LABEL = 'エネミー';
const RADIO_LABEL = 'ラジオ';
const HOME_ZIP_KINDS: ReadonlySet<ZipIdentity['kind']> = new Set<HomeZipIdentity['kind']>([...CONTENT_KINDS, 'guest']);
const COMPLETENESS_RANK: Record<ZipCompleteness, number> = { broken: 0, incomplete: 1, complete: 2 };
const GUEST_RANK = 0;

const isSameLocation = (a: ZipLocation, b: ZipLocation): boolean => a.subDir === b.subDir && a.filename === b.filename;

export const isHomeZipIdentity = (identity: ZipIdentity): identity is HomeZipIdentity => HOME_ZIP_KINDS.has(identity.kind);

export const getHomePath = ({ subDir, filename }: ZipLocation): string => `${subDir}/${filename}`;

const splitHomePath = (path: string): ZipLocation | null => {
  const separator = path.lastIndexOf('/');
  if (separator < 0) return null;
  return { subDir: path.slice(0, separator), filename: path.slice(separator + 1) };
};

const getCharaDir = (completeness: ZipCompleteness): string => {
  if (completeness === 'complete') return HOME_DIR.chara;
  return HOME_DIR.charaFlawed;
};

// HACK: getFileHandleは / \ : * ? " < > | を含む名前で失敗するためサニタイズする。
const getCharaZipName = (charaId: string, name: string, completeness: ZipCompleteness): string =>
  toSafeFileName(`${ZIP_PREFIX}${charaId}_${name}${COMPLETENESS_MARK[completeness]}.zip`);
const getEventStoryZipName = (sectionId: string, name: string, completeness: ZipCompleteness): string =>
  toSafeFileName(`${ZIP_PREFIX}${EVENT_LABEL}_${sectionId}_${name}${COMPLETENESS_MARK[completeness]}.zip`);
// NOTE: chapterは`_`を含まない前提。含むとparseZipNameが分解できない。
const getMainStoryZipName = (chapter: string, sectionId: string, name: string, completeness: ZipCompleteness): string =>
  toSafeFileName(`${ZIP_PREFIX}${chapter}_${sectionId}_${name}${COMPLETENESS_MARK[completeness]}.zip`);
const getAsmrZipName = (sectionId: string, name: string, completeness: ZipCompleteness): string =>
  toSafeFileName(`${ZIP_PREFIX}${ASMR_LABEL}_${sectionId}_${name}${COMPLETENESS_MARK[completeness]}.zip`);
const getDatedZipName = (label: string, date: string, completeness: ZipCompleteness): string =>
  `${ZIP_PREFIX}${label}_${date}${COMPLETENESS_MARK[completeness]}.zip`;

const formatZipName = (subject: ZipSubject, completeness: ZipCompleteness): string => {
  switch (subject.kind) {
    case 'chara':
    case 'guest':
      return getCharaZipName(subject.id, subject.name, completeness);
    case 'event':
      return getEventStoryZipName(subject.id, subject.name, completeness);
    case 'main':
      return getMainStoryZipName(subject.chapter, subject.id, subject.name, completeness);
    case 'asmr':
      return getAsmrZipName(subject.id, subject.name, completeness);
    case 'storyCharaArchive':
      return `${ZIP_PREFIX}${STORY_CHARA_ARCHIVE_LABEL}${COMPLETENESS_MARK[completeness]}.zip`;
    case 'enemies':
      return getDatedZipName(ENEMIES_LABEL, subject.date, completeness);
    case 'radio':
      return getDatedZipName(RADIO_LABEL, subject.date, completeness);
  }
};

const toCompleteness = (mark: string | undefined): ZipCompleteness => {
  if (mark === BROKEN_MARK) return 'broken';
  if (mark === INCOMPLETE_MARK) return 'incomplete';
  return 'complete';
};

const matchZipName = (filename: string): ZipNameParts | null => {
  const match = filename.match(ZIP_NAME_PATTERN);
  if (!match) return null;
  return { head: match[1]!, tail: match[2]!, completeness: toCompleteness(match[3]) };
};

const splitSection = (tail: string): { id: string; name: string } | null => {
  const idAndName = tail.match(SECTION_ID_AND_NAME_PATTERN);
  if (!idAndName) return null;
  return { id: idAndName[1]!, name: idAndName[2]! };
};

const getMainDisplayName = (chapter: string, name: string): string => {
  const shortChapter = chapter.startsWith(MAIN_LABEL) ? chapter.slice(MAIN_LABEL.length) : chapter;
  if (!shortChapter) return name;
  return `${shortChapter}_${name}`;
};

const parseSectionZip = (subDir: string, { head, tail, completeness }: ZipNameParts): ParsedZipName | null => {
  const section = splitSection(tail);
  if (!section) return null;
  if (subDir === HOME_DIR.event && head === EVENT_LABEL) {
    return { identity: { kind: 'event', id: section.id }, completeness, displayName: section.name };
  }
  if (subDir === HOME_DIR.asmr && head === ASMR_LABEL) return { identity: { kind: 'asmr', id: section.id }, completeness, displayName: section.name };
  if (subDir === HOME_DIR.main) {
    return { identity: { kind: 'main', id: section.id, chapter: head }, completeness, displayName: getMainDisplayName(head, section.name) };
  }
  return null;
};

export const parseZipName = (path: string): ParsedZipName | null => {
  const location = splitHomePath(path);
  if (!location) return null;
  const { subDir, filename } = location;
  if (subDir === HOME_DIR.storyCharaArchive) {
    const archive = filename.match(STORY_CHARA_ARCHIVE_NAME_PATTERN);
    if (!archive) return null;
    return { identity: { kind: 'storyCharaArchive' }, completeness: toCompleteness(archive[1]), displayName: filename };
  }
  const parts = matchZipName(filename);
  if (!parts) return null;
  const { head, tail, completeness } = parts;
  if (subDir === HOME_DIR.chara || subDir === HOME_DIR.charaFlawed) return { identity: { kind: 'chara', id: head }, completeness, displayName: tail };
  if (subDir === HOME_DIR.guest) return { identity: { kind: 'guest', id: head }, completeness, displayName: tail };
  if (subDir === HOME_DIR.enemies && head === ENEMIES_LABEL) return { identity: { kind: 'enemies', date: tail }, completeness, displayName: tail };
  if (subDir === HOME_DIR.radio && head === RADIO_LABEL) return { identity: { kind: 'radio', date: tail }, completeness, displayName: tail };
  return parseSectionZip(subDir, parts);
};

const getSubDir = (subject: ZipSubject, completeness: ZipCompleteness): string => {
  switch (subject.kind) {
    case 'chara':
      return getCharaDir(completeness);
    case 'event':
      return HOME_DIR.event;
    case 'main':
      return HOME_DIR.main;
    case 'asmr':
      return HOME_DIR.asmr;
    case 'guest':
      return HOME_DIR.guest;
    case 'storyCharaArchive':
      return HOME_DIR.storyCharaArchive;
    case 'enemies':
      return HOME_DIR.enemies;
    case 'radio':
      return HOME_DIR.radio;
  }
};

const locateZip = (subject: ZipSubject, completeness: ZipCompleteness): ZipLocation => ({
  subDir: getSubDir(subject, completeness),
  filename: formatZipName(subject, completeness),
});

const getIdentityKey = (identity: ZipIdentity): string => {
  switch (identity.kind) {
    case 'chara':
    case 'guest':
    case 'event':
    case 'main':
    case 'asmr':
      return `${identity.kind}:${identity.id}`;
    case 'enemies':
    case 'radio':
      return `${identity.kind}:${identity.date}`;
    case 'storyCharaArchive':
      return identity.kind;
  }
};

// NOTE: enemies/radioは日付を持たず、被写体のキー（日付つき）と一致しない。
export const getRequestKey = ({ kind, id }: { kind: string; id?: string }): string => {
  if (id === undefined) return kind;
  return `${kind}:${id}`;
};

export const canSupersedeGuestZip = (identity: ZipIdentity, completeness: ZipCompleteness): identity is Extract<ZipIdentity, { kind: 'chara' }> =>
  identity.kind === 'chara' && completeness !== 'broken';

export const getSaveLockName = (identity: ZipIdentity): string => {
  switch (identity.kind) {
    case 'chara':
    case 'guest':
      return `saveZip:charaId:${identity.id}`;
    default:
      return `saveZip:${getIdentityKey(identity)}`;
  }
};

const getSupersededGuestKey = (subject: ZipSubject, completeness: ZipCompleteness): string | null => {
  if (!canSupersedeGuestZip(subject, completeness)) return null;
  return getIdentityKey({ kind: 'guest', id: subject.id });
};

export const planPlacement = (subject: ZipSubject, completeness: ZipCompleteness): ZipPlacement => {
  const location = locateZip(subject, completeness);
  const replaceableCompleteness = (Object.keys(COMPLETENESS_RANK) as Array<ZipCompleteness>).filter(
    (c) => COMPLETENESS_RANK[c] <= COMPLETENESS_RANK[completeness],
  );
  const identityKey = getIdentityKey(subject);
  const supersededGuestKey = getSupersededGuestKey(subject, completeness);
  const supersededDirs = replaceableCompleteness.map((c) => getSubDir(subject, c));
  if (supersededGuestKey) supersededDirs.push(HOME_DIR.guest);
  return {
    location,
    supersededDirs: [...new Set(supersededDirs)],
    isSuperseded: (candidate) => {
      if (isSameLocation(candidate, location)) return false;
      const parsed = parseZipName(getHomePath(candidate));
      if (!parsed) return false;
      const candidateKey = getIdentityKey(parsed.identity);
      if (candidateKey === supersededGuestKey) return true;
      return candidateKey === identityKey && replaceableCompleteness.includes(parsed.completeness);
    },
  };
};

export const indexSavedCompleteness = (paths: Iterable<string>): SavedCompletenessByIdentity => {
  const saved = new Map<string, Set<ZipCompleteness>>();
  for (const path of paths) {
    const parsed = parseZipName(path);
    if (!parsed) continue;
    const identityKey = getIdentityKey(parsed.identity);
    const set = saved.get(identityKey);
    if (set) set.add(parsed.completeness);
    else saved.set(identityKey, new Set([parsed.completeness]));
  }
  return saved;
};

const getCharaZipRank = ({ identity, completeness }: HomeZipRankInput): { charaId: string; rank: number } | null => {
  if (completeness === 'broken') return null;
  if (identity.kind === 'guest') return { charaId: identity.id, rank: GUEST_RANK };
  if (identity.kind !== 'chara') return null;
  return { charaId: identity.id, rank: GUEST_RANK + 1 + COMPLETENESS_RANK[completeness] };
};

export const getBestCharaEntryMap = <T extends HomeZipRankInput>(entries: ReadonlyArray<T>): Map<string, T> => {
  const best = new Map<string, { entry: T; rank: number }>();
  for (const entry of entries) {
    const ranked = getCharaZipRank(entry);
    if (!ranked) continue;
    const current = best.get(ranked.charaId);
    if (current && current.rank >= ranked.rank) continue;
    best.set(ranked.charaId, { entry, rank: ranked.rank });
  }
  return new Map(Array.from(best, ([charaId, { entry }]) => [charaId, entry]));
};

export const getBestZipEntryMap = <T extends HomeZipRankInput>(entries: ReadonlyArray<T>): Map<string, T> => {
  const best = new Map<string, T>();
  for (const entry of entries) {
    if (entry.identity.kind === 'guest') continue;
    const key = getRequestKey(entry.identity);
    const current = best.get(key);
    if (current && COMPLETENESS_RANK[current.completeness] >= COMPLETENESS_RANK[entry.completeness]) continue;
    best.set(key, entry);
  }
  return best;
};

export const isSavedAtBest = (subject: ZipSubject, locked: number, saved: SavedCompletenessByIdentity): boolean => {
  const completenesses = saved.get(getIdentityKey(subject));
  return !!completenesses && (completenesses.has('complete') || (locked > 0 && completenesses.has('incomplete')));
};

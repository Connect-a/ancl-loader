export const toSafeFileName = (name: string): string => name.replace(/[/\\:*?"<>|]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));

export const normalizeForSearch = (str: string): string =>
  str
    .normalize('NFKC')
    .replace(/[ぁ-ゖ]/g, (m) => String.fromCharCode(m.charCodeAt(0) + 0x60))
    .replace(/[ァィゥェォッャュョヮ]/g, (m) => String.fromCharCode(m.charCodeAt(0) + 1))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u3099\u309A]/g, '')
    .replace(/[・=*ー\-\s]/g, '');

export const formatSize = (n: number): string => {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
};

export const formatDateTime = (epochMs: number): string => Temporal.Instant.fromEpochMilliseconds(epochMs).toLocaleString();

const toLocalDateTime = (epochMs: number): Temporal.ZonedDateTime =>
  Temporal.Instant.fromEpochMilliseconds(epochMs).toZonedDateTimeISO(Temporal.Now.timeZoneId());

export const formatDateFromSec = (epochSec: number): string => {
  const { year, month, day } = toLocalDateTime(epochSec * 1000);
  return `${year}/${month}/${day}`;
};

export const formatFileDate = (epochMs: number): string => toLocalDateTime(epochMs).toPlainDate().toString().replaceAll('-', '');

export const formatFileTimestamp = (epochMs: number): string =>
  toLocalDateTime(epochMs).toPlainDateTime().toString({ smallestUnit: 'second' }).replace('T', '_').replaceAll(/[-:]/g, '');

export const formatTimeOfDay = (epochMs: number): string => toLocalDateTime(epochMs).toPlainTime().toString({ smallestUnit: 'minute' });

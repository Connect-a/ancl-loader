export const getNowMs = (): number => Temporal.Now.instant().epochMilliseconds;

export const getNowSec = (): number => Math.floor(getNowMs() / 1000);

// NOTE: 時計が戻っても、前の刻印より必ず大きい値を返す。
export const getNextStamp = (previous: number): number => Math.max(getNowMs(), previous + 1);

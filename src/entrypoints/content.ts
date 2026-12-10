import { defineContentScript } from '#imports';
import { awaitingSinceSource, saveTokenFromPage } from '@/repository/gameServer/gameSession';

// NOTE: ゲームはIndexedDBにキャッシュを持ち、それを使うとネットワーク要求が発生せずCDPで取得できない。削除して再取得させる。
// NOTE: blockedは他フレームの接続クローズ後に削除されるため待たない。
const deleteAllIndexedDB = async (): Promise<void> => {
  const names = (await indexedDB.databases()).map((db) => db.name).filter((name): name is string => !!name);
  await Promise.all(
    names.map(
      (name) =>
        new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = () => resolve();
          req.onerror = () => resolve();
          req.onblocked = () => resolve();
        }),
    ),
  );
};

export default defineContentScript({
  matches: ['*://ancl.jp/game/pc/start/*'],
  allFrames: true,
  async main() {
    await saveTokenFromPage(document);
    if ((await awaitingSinceSource.getValue()) !== null) await deleteAllIndexedDB();
  },
});

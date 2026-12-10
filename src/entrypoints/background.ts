import { defineBackground } from '#imports';
import { browser } from 'wxt/browser';
import { configure } from '@zip.js/zip.js';
import { registerCaptureListeners, startAwaiting, stopAwaiting } from '@/background/responseCapture';
import { onMessage } from '@/domain/backgroundContract';
import { syncView } from '@/background/viewSync';
import { clearViews } from '@/repository/gameData/viewCache';
import { capturingItem } from '@/repository/gameServer/gameSession';
import {
  BULK_DOWNLOAD_ALARM_NAME,
  registerBulkDownloadAlertClicks,
  tickBulkDownload,
  startBulkDownload,
  stopBulkDownload,
  haltBulkDownload,
  clearBulkDownload,
  acknowledgeBulkDownloadOutcome,
} from '@/background/bulkDownload/jobRunner';
import { warnOnRejection } from '@/utils/asyncControl';

export default defineBackground(() => {
  configure({ useWebWorkers: false });

  registerCaptureListeners();
  registerBulkDownloadAlertClicks();

  // NOTE: 開発中は版を上げずに読み込み直すため、appVersionの比較だけでは一覧の作り方の変更を拾えない。消えた一覧の名前の残りもここで消える。
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason !== 'update') return;
    warnOnRejection('ancl: 一覧のキャッシュの削除に失敗', clearViews());
  });

  browser.action.onClicked.addListener(() => {
    warnOnRejection('ancl: タブを開けない', browser.tabs.create({ url: browser.runtime.getURL('/app.html') }));
  });

  browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === BULK_DOWNLOAD_ALARM_NAME) await tickBulkDownload();
  });

  onMessage('bulkDownload/start', ({ data }) => startBulkDownload(data));
  onMessage('bulkDownload/stop', ({ data }) => stopBulkDownload(data.jobId));
  onMessage('bulkDownload/halt', () => haltBulkDownload());
  onMessage('bulkDownload/clear', ({ data }) => clearBulkDownload(data.jobId));
  onMessage('bulkDownload/acknowledge', () => acknowledgeBulkDownloadOutcome());
  onMessage('views/sync', ({ data }) => syncView(data.name));
  onMessage('capture/start', () => startAwaiting());
  onMessage('capture/stop', () => stopAwaiting());

  // NOTE: SW再起動でin-memoryの取得中マップは消えるため、残留した読み込み中表示をリセットする。
  warnOnRejection('ancl: 取得中表示のリセットに失敗', capturingItem.setValue([]));

  warnOnRejection('bulkDownload: 再開の確認に失敗', tickBulkDownload());
});

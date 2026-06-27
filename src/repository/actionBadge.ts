import { browser } from 'wxt/browser';

export const setActionBadge = async (text: string, color: string): Promise<void> => {
  await browser.action.setBadgeBackgroundColor({ color });
  await browser.action.setBadgeText({ text });
};

export const clearActionBadge = (): Promise<void> => browser.action.setBadgeText({ text: '' });

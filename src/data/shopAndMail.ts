import type { MailEntryDef, ProgressionState, ShopItemDef, TimeTrialDef } from '../contracts/index.ts';
export const SHOP_ITEMS: readonly ShopItemDef[] = [];
export const MAIL_ENTRIES: readonly MailEntryDef[] = [];
export const TIME_TRIALS: readonly TimeTrialDef[] = [];
export function getUnlockedMail(_progression: ProgressionState): MailEntryDef[] { return []; }

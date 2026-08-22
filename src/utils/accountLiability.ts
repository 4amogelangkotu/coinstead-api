// A liability account's balance represents the amount currently owed, not an
// asset balance: spending increases it, payments/refunds/incoming transfers
// decrease it — the opposite sign convention of a normal asset account. Net
// worth subtracts these instead of adding them.
export const LIABILITY_ACCOUNT_TYPES = new Set(["CREDIT_CARD", "CREDIT_ACCOUNT"]);

export function isLiabilityAccountType(type: string): boolean {
  return LIABILITY_ACCOUNT_TYPES.has(type);
}

export function accountBalanceDelta(accountType: string, rawDelta: number): number {
  return isLiabilityAccountType(accountType) ? -rawDelta : rawDelta;
}

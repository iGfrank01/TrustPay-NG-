"use client";

// Shared across the seller header pill and the Home page's wallet card so
// toggling the eye icon in either place updates both instantly, without a
// React context spanning the server/client layout boundary.
export const WALLET_VISIBILITY_KEY = "tp_wallet_balance_visible";
export const WALLET_VISIBILITY_EVENT = "tp-wallet-visibility-change";

export function readWalletVisible(): boolean {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(WALLET_VISIBILITY_KEY) !== "0";
}

export function writeWalletVisible(visible: boolean): void {
  window.localStorage.setItem(WALLET_VISIBILITY_KEY, visible ? "1" : "0");
  window.dispatchEvent(
    new CustomEvent<boolean>(WALLET_VISIBILITY_EVENT, { detail: visible })
  );
}

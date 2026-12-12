"use client";

import { useFormStatus } from "react-dom";
import type { ComponentProps } from "react";

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
  ...props
}: ComponentProps<"button"> & {
  pendingText?: string;
  variant?: "primary" | "secondary" | "dev";
}) {
  const { pending } = useFormStatus();

  const styles = {
    primary:
      "bg-brand text-white hover:bg-brand-dark disabled:bg-brand/50",
    secondary:
      "bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:text-slate-400",
    dev: "bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-300 hover:bg-amber-200",
  }[variant];

  return (
    <button
      {...props}
      disabled={pending || props.disabled}
      className={`w-full rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${styles} ${props.className ?? ""}`}
    >
      {pending ? pendingText ?? "Please wait…" : children}
    </button>
  );
}

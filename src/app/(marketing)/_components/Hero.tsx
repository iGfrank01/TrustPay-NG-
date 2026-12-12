import Link from "next/link";
import { CheckCircle2, MessageCircle, Zap } from "lucide-react";

export function Hero({
  platformName,
  autoReleaseHours,
}: {
  platformName: string;
  autoReleaseHours: number;
}) {
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-emerald-50/60 to-white">
      <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-2 lg:items-center">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20">
            <MessageCircle className="h-3.5 w-3.5" />
            Built for WhatsApp &amp; Instagram sellers
          </span>

          <h1 className="mt-5 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Get paid the instant
            <br />
            <span className="text-brand">your buyer confirms delivery.</span>
          </h1>

          <p className="mt-5 max-w-lg text-base leading-7 text-slate-600">
            {platformName} holds your buyer&apos;s money in escrow until delivery.
            The moment they tap &ldquo;Confirm &amp; Release,&rdquo; your payout lands
            in your wallet instantly — no waiting. If they go quiet, a {autoReleaseHours}-hour
            safety timer releases it for you automatically.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg bg-brand px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark"
            >
              Create a Free Escrow Link
            </Link>
            <a
              href="#how-it-works"
              className="rounded-lg px-6 py-3 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 transition-colors hover:bg-slate-50"
            >
              See how it works
            </a>
          </div>

          <div className="mt-6 flex items-center gap-2 text-xs text-slate-500">
            <CheckCircle2 className="h-4 w-4 text-brand" />
            No app download for buyers — it&apos;s just a link.
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
            <Zap className="h-4 w-4 text-brand" />
            Instant payout on confirmation — {autoReleaseHours}h auto-release as a fallback.
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-sm">
          <div className="rounded-2xl bg-white p-5 shadow-xl ring-1 ring-slate-900/5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium uppercase tracking-wide text-emerald-700">
                Escrow Protected
              </span>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20">
                Delivered — Funds Released
              </span>
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-900">
              iPhone 13 Pro, 128GB
            </p>
            <p className="text-xs text-slate-500">Sold by Ada&apos;s Closet</p>

            <dl className="mt-4 space-y-1 border-t border-slate-100 pt-4 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Item price</dt>
                <dd className="text-slate-900">₦450,000.00</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Delivery fee</dt>
                <dd className="text-slate-900">₦2,500.00</dd>
              </div>
              <div className="flex justify-between font-semibold text-slate-900">
                <dt>Buyer paid</dt>
                <dd>₦461,500.00</dd>
              </div>
            </dl>
          </div>

          <div className="absolute -bottom-6 -left-6 hidden rounded-xl bg-white p-3 shadow-lg ring-1 ring-slate-900/5 sm:block">
            <p className="flex items-center gap-1 text-xs font-medium text-slate-900">
              <Zap className="h-3.5 w-3.5 text-brand" />
              Instant payout
            </p>
            <p className="text-xs text-slate-400">Credited the moment buyer confirmed</p>
          </div>
        </div>
      </div>
    </section>
  );
}

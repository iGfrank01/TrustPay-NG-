import { Link2, Lock, PackageCheck } from "lucide-react";

function buildSteps(autoReleaseHours: number) {
  return [
    {
      icon: Link2,
      title: "1. Share your escrow link",
      seller: "Seller: paste the generated link into your WhatsApp or Instagram DM.",
      buyer: "Buyer: open the link — no app to download, works right in your browser.",
    },
    {
      icon: Lock,
      title: "2. Buyer pays into escrow",
      seller: "Seller: you're notified the moment funds land — ship the item now.",
      buyer: "Buyer: your money is held safely, not sent to the seller yet.",
    },
    {
      icon: PackageCheck,
      title: "3. Confirm delivery, seller gets paid",
      seller: `Seller: the moment they confirm, funds hit your wallet instantly — or automatically after ${autoReleaseHours}h if they go quiet.`,
      buyer: `Buyer: inspect the item, then confirm — or report a problem within ${autoReleaseHours}h.`,
    },
  ];
}

export function HowItWorks({ autoReleaseHours }: { autoReleaseHours: number }) {
  const STEPS = buildSteps(autoReleaseHours);
  return (
    <section id="how-it-works" className="bg-white py-16 sm:py-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="text-center">
          <h2 className="text-3xl font-bold tracking-tight text-slate-900">
            How it works
          </h2>
          <p className="mt-2 text-sm text-slate-500">
            Three steps, built for how Nigerians actually sell on social media.
          </p>
        </div>

        <div className="mt-12 grid gap-8 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <div key={step.title} className="relative">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-white">
                <step.icon className="h-6 w-6" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-slate-900">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {step.seller}
              </p>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                {step.buyer}
              </p>
              {i < STEPS.length - 1 && (
                <div
                  aria-hidden
                  className="absolute right-[-1.5rem] top-6 hidden h-px w-12 bg-slate-200 sm:block"
                />
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

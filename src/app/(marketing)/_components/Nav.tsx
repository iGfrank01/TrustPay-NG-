import Link from "next/link";

export function Nav({ platformName }: { platformName: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <Link href="/" className="flex items-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- static vector logo, next/image's optimizer rejects SVG */}
          <img src="/logo.svg" alt={platformName} width={150} height={38} />
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-medium text-slate-600 sm:flex">
          <a href="#how-it-works" className="hover:text-slate-900">
            How it works
          </a>
          <a href="#calculator" className="hover:text-slate-900">
            Fee calculator
          </a>
        </nav>

        <Link
          href="/login"
          className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-dark"
        >
          Sign in as a seller
        </Link>
      </div>
    </header>
  );
}

export function Footer({ platformName }: { platformName: string }) {
  return (
    <footer className="border-t border-slate-100 bg-white py-8">
      <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-4 text-sm text-slate-400 sm:px-6">
        <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-medium">
          <a href="/terms" className="hover:text-slate-600">
            Terms of Service
          </a>
          <a href="/privacy" className="hover:text-slate-600">
            Privacy Policy
          </a>
          <a href="/escrow-policy" className="hover:text-slate-600">
            Escrow Policy
          </a>
        </nav>
        <div className="flex flex-col items-center gap-1 sm:flex-row sm:gap-3">
          <p>© {new Date().getFullYear()} {platformName}. All rights reserved.</p>
          <p className="hidden sm:inline">·</p>
          <p>Built for Nigerian social commerce.</p>
        </div>
      </div>
    </footer>
  );
}

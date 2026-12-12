export function Footer({ platformName }: { platformName: string }) {
  return (
    <footer className="border-t border-slate-100 bg-white py-8">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-sm text-slate-400 sm:flex-row sm:px-6">
        <p>© {new Date().getFullYear()} {platformName}. All rights reserved.</p>
        <p>Built for Nigerian social commerce.</p>
      </div>
    </footer>
  );
}

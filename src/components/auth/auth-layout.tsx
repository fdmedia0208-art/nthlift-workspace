import { Logo } from '@/components/shell/logo';

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <Logo className="mb-10" />
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-navy-900 lg:block">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.10),transparent_55%)]" />
        <div className="relative flex h-full flex-col justify-end p-14 text-white">
          <p className="max-w-md text-3xl leading-tight font-semibold tracking-tight">Assign creative work in seconds. Ship it on time.</p>
          <p className="mt-4 max-w-md text-navy-200">One place for briefs, files, feedback and approvals — for every client, reel, carousel and shoot.</p>
          <div className="mt-10 grid max-w-md grid-cols-3 gap-3 text-sm">
            {['Quick Assign', 'Review & approve', 'Live workload'].map((t) => (
              <div key={t} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-navy-100">{t}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

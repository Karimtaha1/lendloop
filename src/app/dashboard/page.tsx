import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { Dashboard } from "@/components/Dashboard";

export default function DashboardPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-8 px-6 py-10">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/" className="grid h-9 w-9 place-items-center rounded-xl bg-stone-900 text-sm font-semibold text-stone-50">
            LL
          </Link>
          <div>
            <h1 className="text-lg font-semibold leading-tight">Your LendLoop</h1>
            <p className="text-xs text-stone-500">List, request, and keep track of loans.</p>
          </div>
        </div>
        <UserButton />
      </header>
      <Dashboard />
    </main>
  );
}

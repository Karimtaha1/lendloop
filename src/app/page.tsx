import Link from "next/link";
import { Show, SignInButton, SignUpButton, UserButton } from "@clerk/nextjs";
import { PublicToolList } from "@/components/PublicToolList";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-12 px-6 py-14">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-stone-900 text-sm font-semibold text-stone-50">
            LL
          </span>
          <span className="text-lg font-semibold tracking-tight">LendLoop</span>
        </div>
        <nav className="flex items-center gap-3 text-sm">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="rounded-lg px-3 py-2 text-stone-700 hover:bg-stone-200">Sign in</button>
            </SignInButton>
            <SignUpButton mode="modal">
              <button className="rounded-lg bg-stone-900 px-3 py-2 font-medium text-stone-50 hover:bg-stone-700">
                Join the loop
              </button>
            </SignUpButton>
          </Show>
          <Show when="signed-in">
            <Link href="/dashboard" className="rounded-lg bg-stone-900 px-3 py-2 font-medium text-stone-50">
              Open dashboard
            </Link>
            <UserButton />
          </Show>
        </nav>
      </header>

      <section className="flex flex-col gap-4">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Borrow what you need.</h1>
        <p className="max-w-xl text-lg text-stone-600">
          Lend what you don&apos;t. A neighbourhood board for sharing tools, with reminders that send
          themselves so nobody has to chase anybody.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="rounded-xl bg-stone-900 px-5 py-3 font-medium text-stone-50 hover:bg-stone-700">
                Sign in to lend or borrow
              </button>
            </SignInButton>
          </Show>
          <Show when="signed-in">
            <Link href="/dashboard" className="rounded-xl bg-stone-900 px-5 py-3 font-medium text-stone-50">
              Go to your dashboard
            </Link>
          </Show>
          <span className="text-sm text-stone-500">Free, local, and no group chat required.</span>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Available right now</h2>
          <span className="text-xs uppercase tracking-wide text-stone-500">Name and category only</span>
        </div>
        <PublicToolList />
      </section>

      <footer className="mt-auto flex flex-col gap-1 border-t border-stone-200 pt-6 text-sm text-stone-500">
        <span>LendLoop is a fictional product built as a take-home exercise.</span>
        <span>Sign in to list a tool, request one, or manage your loans.</span>
      </footer>
    </main>
  );
}

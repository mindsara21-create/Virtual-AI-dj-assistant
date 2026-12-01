import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-black px-4 text-center text-white">
      <p className="text-sm uppercase tracking-widest text-purple-400">Galaxy Workers Music</p>
      <h1 className="mt-2 text-5xl font-bold sm:text-6xl">MixGPT</h1>
      <p className="mt-2 text-xl text-gray-300">Virtual AI DJ Assistant</p>
      <p className="mt-6 max-w-md text-gray-400">
        Mix tracks by hand or just tell MixGPT what you want. The world&apos;s first hybrid AI DJ system.
      </p>
      <div className="mt-8 flex gap-3">
        <Link href="/studio" className="rounded-lg bg-purple-600 px-6 py-3 font-semibold hover:bg-purple-700">
          Open Studio
        </Link>
        <Link href="/auth" className="rounded-lg border border-white/20 px-6 py-3 font-semibold hover:bg-white/10">
          Sign in
        </Link>
      </div>
      <p className="mt-10 text-xs text-gray-600">Powered by Galaxy Mix AI</p>
    </main>
  );
}
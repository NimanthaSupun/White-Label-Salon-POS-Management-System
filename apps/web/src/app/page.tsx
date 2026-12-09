export default function Home() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-lg rounded-2xl bg-white p-10 text-center shadow-lg">
        <h1 className="text-3xl font-bold text-slate-900">
          Salon POS
        </h1>

        <p className="mt-3 text-slate-500">
          White-Label Salon Management System
        </p>

        <div className="mt-6 rounded-lg bg-green-100 px-4 py-3 text-green-700">
          Development environment is running successfully.
        </div>

        <p className="mt-6 text-sm text-slate-400">
          Version 0.1.0
        </p>
      </div>
    </main>
  );
}
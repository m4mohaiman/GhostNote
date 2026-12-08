import CreateNote from "@/components/CreateNote";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-50 p-6 font-sans dark:bg-black">
      <CreateNote />
    </main>
  );
}

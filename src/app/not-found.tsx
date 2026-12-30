import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "404 | Utkarsh Bali" };

export default function NotFound() {
  return (
    <main className="lost">
      <h1>404</h1>
      <p>
        nothing here. <Link href="/">go home</Link>
      </p>
    </main>
  );
}

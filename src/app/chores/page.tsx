"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Chores are now on the Tasks tab; kept so old links still open. */
export default function ChoresRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/tasks"), [router]);
  return null;
}

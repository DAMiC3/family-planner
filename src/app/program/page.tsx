"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** "My program" is now the Calendar tab; kept so old links and home-screen installs still open. */
export default function ProgramRedirect() {
  const router = useRouter();
  useEffect(() => router.replace("/calendar"), [router]);
  return null;
}

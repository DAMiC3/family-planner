import type { Metadata } from "next";
import { SleepView } from "./view";

export const metadata: Metadata = { title: "Sleep schedule" };

export default function Page() {
  return <SleepView />;
}

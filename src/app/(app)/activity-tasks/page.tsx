import type { Metadata } from "next";
import { ActivityTasksView } from "./view";

export const metadata: Metadata = { title: "Tasks for activities" };

export default function Page() {
  return <ActivityTasksView />;
}

import type { Metadata } from "next";
import EightsOnPylons from "@/components/maneuvers/EightsOnPylons";
import { EIGHTS_ON_PYLONS } from "@/maneuvers";

export const metadata: Metadata = {
  title: "Eights on Pylons · Airplane Systems",
  description: EIGHTS_ON_PYLONS.lead,
};

export default function Page() {
  return <EightsOnPylons />;
}

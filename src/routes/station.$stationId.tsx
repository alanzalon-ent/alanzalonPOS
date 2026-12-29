import { createFileRoute } from "@tanstack/react-router";
import { StationDisplay } from "@/components/pos/StationDisplay";

export const Route = createFileRoute("/station/$stationId")({
  head: () => ({ meta: [
    { title: "Station Display — Alanzalon Enterprise POS" },
    { name: "description", content: "Preparation station queue of pending orders." },
  ] }),
  component: StationRoute,
});

function StationRoute() {
  const { stationId } = Route.useParams();
  return <StationDisplay stationId={stationId} />;
}

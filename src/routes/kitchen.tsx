import { createFileRoute } from "@tanstack/react-router";
import { StationDisplay } from "@/components/pos/StationDisplay";

export const Route = createFileRoute("/kitchen")({
  head: () => ({ meta: [
    { title: "Kitchen Display — Alanzalon Enterprise POS" },
    { name: "description", content: "Pastry and food queue of pending and ready orders." },
  ] }),
  component: () => <StationDisplay stationId="kitchen" />,
});

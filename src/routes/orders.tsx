import { createFileRoute } from "@tanstack/react-router";
import { StationDisplay } from "@/components/pos/StationDisplay";

export const Route = createFileRoute("/orders")({
  head: () => ({ meta: [
    { title: "Active Orders — Alanzalon Enterprise POS" },
    { name: "description", content: "All active orders across bar and kitchen stations." },
    { property: "og:title", content: "Active Orders — Alanzalon Enterprise POS" },
    { property: "og:description", content: "All active orders across bar and kitchen stations." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: () => <StationDisplay stationId="all" />,
});

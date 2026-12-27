import { createFileRoute } from "@tanstack/react-router";
import { StationDisplay } from "@/components/pos/StationDisplay";

export const Route = createFileRoute("/bar")({
  head: () => ({ meta: [
    { title: "Bar Display — Alanzalon Enterprise POS" },
    { name: "description", content: "Barista queue of pending, preparing and ready drink orders." },
  ] }),
  component: () => <StationDisplay station="bar" />,
});

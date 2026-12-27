import { createFileRoute } from "@tanstack/react-router";
import { DevicePicker } from "@/components/pos/DeviceGate";

export const Route = createFileRoute("/device")({
  head: () => ({ meta: [
    { title: "Choose display device — Alanzalon Enterprise POS" },
    { name: "description", content: "Choose which display device this screen is." },
  ] }),
  component: DevicePicker,
});

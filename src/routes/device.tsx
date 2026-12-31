import { createFileRoute } from "@tanstack/react-router";
import { DevicePage } from "@/components/pos/DeviceGate";

export const Route = createFileRoute("/device")({
  head: () => ({ meta: [
    { title: "Device — Alanzalon Enterprise POS" },
    { name: "description", content: "Connect other devices to this shop through the Cashier local server." },
  ] }),
  component: DevicePage,
});

import { createFileRoute } from "@tanstack/react-router";
import { DevicePicker } from "@/components/pos/DeviceGate";

export const Route = createFileRoute("/device")({
  head: () => ({ meta: [
    { title: "Device — Alanzalon Enterprise POS" },
    { name: "description", content: "Connect other devices to this shop, or choose which display device this screen is." },
  ] }),
  component: DevicePicker,
});

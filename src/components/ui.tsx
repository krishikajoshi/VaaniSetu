import { AudioLines, CircleCheck, Info } from "lucide-react";
import type { ReactNode } from "react";
import { statusLabels, type Status } from "@/lib/domain";

const waveform = [13, 24, 34, 19, 37, 28, 15, 29, 42, 24, 33, 19, 28, 12, 22, 13];

export function Waveform({ active = false }: { active?: boolean }) {
  return (
    <span className={active ? "waveform waveform-active" : "waveform"} aria-hidden="true">
      {waveform.map((height, index) => (
        <span key={index} style={{ height: `${height}px`, animationDelay: `${index * -0.073}s` }} />
      ))}
    </span>
  );
}

export function Notice({ type = "info", children }: { type?: "info" | "error" | "success"; children: ReactNode }) {
  const Icon = type === "success" ? CircleCheck : Info;
  return (
    <div className={`notice notice-${type}`} role={type === "error" ? "alert" : type === "success" ? "status" : undefined}>
      <Icon size={19} aria-hidden="true" /><div>{children}</div>
    </div>
  );
}

export function Status({ status, label }: { status: Status; label?: string }) {
  return <span className={`status status-${status}`}>{label ?? statusLabels[status]}</span>;
}

export function LoadingPortal() {
  return (
    <div className="site-width loading-portal" role="status">
      <AudioLines size={24} aria-hidden="true" /> Loading the demo portal…
    </div>
  );
}

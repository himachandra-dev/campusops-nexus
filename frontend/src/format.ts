export const fmt = (value?: string | null): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

export const fmtDate = (value?: string | null): string => {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
};

export const cap = (value?: string | null): string => value?.replace(/_/g, " ") || "—";

export const statusClass = (status: string): string =>
  "status " + (status || "unknown").toLowerCase().replace(/\s+/g, "-");

export const rupee = (value: number): string => `₹${Number(value || 0).toLocaleString("en-IN")}`;

export const toLocalInput = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export const deliveryLabel = (status: string): string => {
  if (status === "sent") return "Sent";
  if (status === "failed") return "Failed";
  return "Queued (not sent)";
};

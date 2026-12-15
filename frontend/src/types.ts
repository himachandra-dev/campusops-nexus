export interface Me {
  username: string;
  name: string;
  role: string;
  email?: string | null;
  authority: string;
  permissions: string[];
}

export interface Incident {
  id: number;
  title: string;
  description: string;
  category: string;
  location: string;
  urgency: "Critical" | "High" | "Medium" | "Low" | string;
  asset: string;
  status: string;
  reporter: string;
  assigned_to: number | null;
  assigned_name?: string | null;
  created_at: string;
  sla_due: string;
  summary: string;
  correlation_group: string;
  required_part: string;
  part_reserved: number;
  blocked_reason: string;
  source: string;
  resolved_at?: string | null;
  escalated: number;
  repair_cost: number;
  sla_overdue?: boolean;
}

export interface Room {
  id: number;
  code: string;
  building: string;
  floor: number;
  capacity: number;
  equipment: string;
  kind: string;
  available: boolean;
}

export interface ClassSlot {
  id: number;
  room_code: string;
  course_code: string;
  course_name: string;
  faculty: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  session_type: string;
}

export interface Staff {
  id: number;
  name: string;
  username?: string | null;
  skills: string;
  shift_start: number;
  shift_end: number;
  available: boolean;
  max_jobs: number;
  workload: number;
  on_shift: boolean;
}

export interface StockItem {
  id: number;
  sku: string;
  name: string;
  quantity: number;
  reorder_level: number;
  unit_cost: number;
}

export interface Booking {
  id: number;
  room_code: string;
  title: string;
  requester: string;
  start_at: string;
  end_at: string;
  status: string;
  created_at?: string;
}

export interface Approval {
  id: number;
  incident_id: number | null;
  kind: string;
  requested_by: string;
  amount: number;
  reason: string;
  status: string;
  decided_by?: string | null;
  created_at: string;
  decided_at?: string | null;
  note?: string;
  payload?: string;
}

export interface Notification {
  id: number;
  channel: string;
  recipient: string;
  subject: string;
  body: string;
  created_at: string;
  status: string;
  error?: string | null;
  sent_at?: string | null;
  event_key?: string;
}

export interface EmailRow {
  id: number;
  sender: string;
  subject: string;
  body: string;
  received_at: string;
  processed: number;
  incident_id: number | null;
  status: string;
  message: string;
}

export interface HistoryRow {
  id: number;
  room_code: string;
  category: string;
  description: string;
  action: string;
  cost: number;
  resolved_at: string;
  incident_id: number | null;
}

export interface Analytics {
  total: number;
  open: number;
  resolved: number;
  resolution_rate: number;
  sla_overdue: number;
  escalated: number;
  sla: {
    active: number;
    overdue: number;
    resolved_total: number;
    resolved_on_time: number | null;
    compliance_pct: number | null;
    compliance_window: string;
  };
  avg_resolution_hours: number | null;
  low_stock: number;
  out_of_stock: number;
  shortages: { sku: string; name: string; quantity: number; reorder_level: number }[];
  staff_utilisation: number;
  staff_available: number;
  staff_total: number;
  recurring: { location: string; category: string; count: number }[];
  category_counts: Record<string, number>;
  source_counts: Record<string, number>;
  repair_spend: number;
  scoped?: boolean;
}

export interface Dashboard {
  scope: "all" | "own" | "assigned";
  role: string;
  counts: Record<string, number>;
  incidents: Incident[];
  inventory: StockItem[];
  staff: Staff[];
  bookings: Booking[];
  approvals: Approval[];
  notifications: Notification[];
  rooms: Room[];
  classes: ClassSlot[];
  emails: EmailRow[];
  history: HistoryRow[];
  analytics: Analytics;
  integrations: { email: string; webhook: string };
  generated_at: string;
  me: Me;
}

export interface PublicSummary {
  name: string;
  platform: string;
  tagline: string;
  description: string;
  version: string;
  roles: { name: string; authority: string }[];
  intake_channels: string[];
  approval_kinds: string[];
  sla_hours: Record<string, number>;
  repair_approval_threshold: number;
  counts: {
    rooms: number;
    rooms_available: number;
    buildings: number;
    staff: number;
    staff_available: number;
    inventory_items: number;
    low_stock: number;
    class_slots: number;
  };
}

export interface Ctx {
  data: Dashboard;
  me: Me;
  refresh: () => Promise<void>;
  run: (fn: () => Promise<any>, success?: string) => Promise<any>;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}

export const hasPerm = (me: Me, permission: string): boolean =>
  me.permissions.includes("*") || me.permissions.includes(permission);

export const VALID_TRANSITIONS: Record<string, string[]> = {
  Open: ["Triaged", "Assigned", "Blocked", "Cancelled"],
  Triaged: ["Assigned", "In Progress", "Blocked", "Cancelled"],
  Assigned: ["In Progress", "Blocked", "Open", "Cancelled"],
  "In Progress": ["Blocked", "Resolved", "Assigned"],
  Blocked: ["Assigned", "In Progress", "Cancelled"],
  Resolved: ["Closed", "In Progress"],
  Closed: [],
  Cancelled: [],
};

export const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

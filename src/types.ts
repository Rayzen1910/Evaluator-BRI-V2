export type OverallStatus = "Sesuai Standar" | "Perlu Perbaikan" | "Kurang Standar";
export type KpiStatus = "ok" | "warning" | "danger" | "neutral";
export type RoleOption = "Otomatis" | "Teller" | "CS" | "Mantri" | "Satpam";

export interface EvaluationKpi {
  label: string;
  value: string;
  status: KpiStatus;
}

export interface TranscriptLine {
  timestamp: string;
  speaker: string;
  text: string;
  flagged?: boolean;
}

export interface ChecklistItem {
  item: string;
  passed: boolean;
  timestamp?: string;
  note?: string;
}

export interface EvaluationResult {
  staffName: string;
  role: string;
  unitName: string;
  duration: string;
  overallStatus: OverallStatus;
  summary: string;
  kpis: EvaluationKpi[];
  transcript: TranscriptLine[];
  checklist: ChecklistItem[];
  visualNotes: string;
  fullExplanation: string;
}

export interface FollowUpMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  createdAt: number;
  attachmentName?: string;
  attachmentDuration?: string;
  attachmentKind?: "video" | "audio" | "text";
  action?: "open_api_settings";
}

export interface EvaluationSession {
  id: string;
  group: "Hari Ini" | "Kemarin" | "Sebelumnya";
  sidebarLabel: string;
  headerTitle: string;
  createdAt: number;
  pinned?: boolean;
  attachmentName?: string;
  attachmentDuration?: string;
  attachmentKind?: "video" | "audio" | "text";
  selectedRole: string;
  userNote: string;
  evaluation: EvaluationResult;
  followUps: FollowUpMessage[];
  workflowStatus?: "analyzing" | "unread" | "done";
  errorMessage?: string;
}

export interface ScriptFile {
  id: string;
  name: string;
  sizeLabel: string;
  active: boolean;
  content: string;
  contentHash?: string;
  uploadedAt: number;
}

export interface AppSettings {
  fastModeAudioOnly: boolean;
  geminiApiKey?: string;
  geminiApiKeys?: string[];
  openRouterApiKey?: string;
  openRouterApiKeys?: string[];
  freeAiApiKey?: string;
  freeAiApiKeys?: string[];
  keepScreenAwake?: boolean;
  unitName: string;
  slaLimit: string;
  includeTimestampsInWa: boolean;
  sendShortcut?: "enter" | "ctrl_enter";
  theme?: "light" | "dark";
  enableFreeAiFollowUp?: boolean;
  redactSensitiveNumbers?: boolean;
}

export interface HealthStatus {
  ok: boolean;
  geminiConfigured: boolean;
  model: string;
  checkedAt?: number;
}

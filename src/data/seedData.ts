import { AppSettings, EvaluationSession, ScriptFile } from "../types";

export const DEFAULT_SETTINGS: AppSettings = {
  fastModeAudioOnly: false,
  keepScreenAwake: true,
  unitName: "Unit Sukorame",
  slaLimit: "02:00",
  includeTimestampsInWa: true,
};

export const INITIAL_SCRIPTS: ScriptFile[] = [];

export const INITIAL_SESSIONS: EvaluationSession[] = [];

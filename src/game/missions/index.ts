// All missions, in menu order. New missions are data: add them here.
import type { MissionDef } from '../mission';
import { ORE_LANE } from './oreLane';
import { CAPITAL_DRILL, FLIGHT_SCHOOL, LIVE_FIRE } from './training';

export const MISSION_LIST: MissionDef[] = [FLIGHT_SCHOOL, LIVE_FIRE, CAPITAL_DRILL, ORE_LANE];
export const MISSIONS: Record<string, MissionDef> = Object.fromEntries(MISSION_LIST.map((m) => [m.id, m]));

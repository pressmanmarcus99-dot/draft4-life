// What jobs exist, which industry each belongs to and what they pay. The rules themselves are in the sims.
import './forklift';
import './mower';
import './baggage';
import './kitchen';

export interface JobInfo {
  id: string;
  industry: string;
  title: string;
  blurb: string;
  keys: string;
}
export const JOB_INFO: ReadonlyArray<JobInfo> = [
  { id: 'forklift', industry: 'Construction', title: 'Forklift operator', blurb: 'Move steel, brick and lumber from the yard and the racks into the delivery bays. Damaged loads and crashes cost you.', keys: 'W/S drive · A/D steer · R lift · F lower' },
  { id: 'mower', industry: 'Landscaping', title: 'Lawn mowing', blurb: 'Mow the whole lawn on a ride-on mower before time runs out, without mowing the flower beds or sprinklers or driving into the pond.', keys: 'W/S drive · A/D turn · Space blades' },
  { id: 'baggage', industry: 'Airline & airport', title: 'Baggage tug driver', blurb: 'Hitch baggage carts, tow them across the apron without speeding or clipping an aircraft, and park each one beside the right flight.', keys: 'W/S drive · A/D steer · Space release hitch' },
  { id: 'kitchen', industry: 'Restaurant', title: 'Line cook', blurb: 'Take buns, patties and lettuce, chop and grill them yourself, build the burger on a plate and carry it to the right table before the customer walks out.', keys: 'W/S walk · A/D turn · E grab/put down · F knife' },
];
/** The career ladder every position shares: titles per rung, what each rung pays relative to the base rate, and the
 *  experience (sum of shift scores) needed to reach it. Level 0 means "not hired yet". */
export const LEVEL_TITLES = ['Applicant', 'Trainee', 'Operator', 'Senior', 'Supervisor'];
export const LEVEL_PAY = [0, 0.8, 1, 1.3, 1.7];
export const LEVEL_XP = [0, 0, 250, 700, 1500];
export const HIRE_SCORE = 60; // the first shift at a workplace is the interview
export const PROMOTION_BONUS = 100;
export const levelFor = (xp: number): number => {
  let l = 1;
  for (let i = 2; i < LEVEL_XP.length; i++) if (xp >= LEVEL_XP[i]) l = i;
  return l;
};
export const jobInfo = (id: string): JobInfo | undefined => JOB_INFO.find((j) => j.id === id);

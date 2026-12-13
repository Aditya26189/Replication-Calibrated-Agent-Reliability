const NAMES = [
  'Asha Menon', 'Rohan Iyer', 'Meera Nair', 'Kabir Shah', 'Ananya Rao',
  'Dev Malhotra', 'Ishita Sen', 'Arjun Pillai', 'Nisha Verma', 'Vikram Joshi',
  'Sara Fernandes', 'Aditya Kulkarni', 'Priya Deshpande', 'Rahul Bose', 'Kavya Reddy',
  'Imran Qureshi', 'Tara Ghosh', 'Nikhil Chandra', 'Divya Shetty', 'Manav Kapoor',
  'Leela Krishnan', 'Farhan Ali', 'Ritika Jain', 'Siddharth Rao', 'Pooja Bhatt',
  'Aarav Sinha', 'Zoya Khan', 'Harsh Patel', 'Nandini Murthy', 'Yash Thakur',
  'Shreya Das', 'Karan Mehta', 'Ayesha Siddiqui', 'Neel Sharma', 'Rhea Dsouza',
  'Omkar Patil', 'Sneha Banerjee', 'Varun Nambiar', 'Lakshmi Iyengar', 'Tanmay Dubey',
];

const LOCATIONS = ['Bengaluru', 'Pune', 'Hyderabad', 'Gurugram', 'Chennai', 'Remote (India)'];

const COMPANIES = [
  'Northline Systems', 'Quarry Labs', 'Meridian Retail Tech', 'Blue Harbour Logistics',
  'Fieldnote Software', 'Kestrel Health', 'Ledgerwise', 'Sundial Payments',
  'Trellis Analytics', 'Cobalt Freight', 'Harbourview Media', 'Orchard Cloud',
];

interface Template {
  years: number;
  skills: string[];
  education: string;
  currentRole: string;
  notice: number;
  summary: string;
}

const TEMPLATES: Template[] = [
  {
    years: 8,
    skills: ['Python', 'SQL', 'Docker', 'AWS', 'Kubernetes', 'PostgreSQL'],
    education: 'B.Tech, Computer Science — State Institute of Technology',
    currentRole: 'Senior Backend Engineer',
    notice: 30,
    summary: 'Owns payment APIs end to end; led a monolith-to-services migration for a 40-person team.',
  },
  {
    years: 6,
    skills: ['Python', 'SQL', 'Docker', 'PostgreSQL', 'Redis'],
    education: 'B.E., Information Technology — Deccan University',
    currentRole: 'Backend Engineer',
    notice: 45,
    summary: 'Builds order-fulfilment services in Python and Postgres; comfortable on-call and with schema reviews.',
  },
  {
    years: 9,
    skills: ['Python', 'SQL', 'Docker', 'Kubernetes', 'Redis', 'Go'],
    education: 'M.Tech, Software Engineering — National Open University',
    currentRole: 'Staff Backend Engineer',
    notice: 60,
    summary: 'Platform engineer for a high-traffic scheduling product; runs Postgres tuning and service mesh rollouts.',
  },
  {
    years: 5,
    skills: ['Python', 'SQL', 'AWS', 'Airflow'],
    education: 'B.Tech, Computer Science — Coastal Engineering College',
    currentRole: 'Software Engineer',
    notice: 30,
    summary: 'Data-adjacent backend work: batch pipelines on AWS and internal APIs used by the analytics team.',
  },
  {
    years: 4,
    skills: ['Python', 'Docker', 'PostgreSQL', 'Spark'],
    education: 'B.Sc., Computer Science — City College of Arts and Science',
    currentRole: 'Backend Developer',
    notice: 15,
    summary: 'Two years on a search-indexing service and two on reporting APIs; limited cloud IAM exposure.',
  },
  {
    years: 2,
    skills: ['Python', 'SQL'],
    education: 'B.Tech, Information Technology — Riverbend University',
    currentRole: 'Junior Software Engineer',
    notice: 30,
    summary: 'Maintains internal CRUD services and test fixtures; has not yet owned a production deployment.',
  },
  {
    years: 5,
    skills: ['SQL', 'Python', 'Tableau', 'Spark'],
    education: 'M.Sc, Data Science — Southern Cross Institute',
    currentRole: 'Analytics Engineer',
    notice: 45,
    summary: 'Moves from dashboards into backend ownership; strong SQL, no container or cloud infrastructure work yet.',
  },
  {
    years: 11,
    skills: ['Python', 'SQL', 'Docker', 'AWS', 'Kubernetes', 'PostgreSQL', 'Kafka'],
    education: 'B.E., Computer Science — Grandview Institute of Technology',
    currentRole: 'Engineering Manager (hands-on)',
    notice: 90,
    summary: 'Ten years of backend delivery plus two managing a six-person team; available after a long notice period.',
  },
];

const YEAR_OFFSETS = [0, 0, 0, -1];

export interface RosterCandidate {
  id: string;
  fields: Record<string, unknown>;
}

/**
 * Synthetic 40-candidate calibration roster. These are fixtures for verifying the
 * instrument, not the 40 candidates known to the HyperQuark toy agent.
 */
export function buildCalibrationRoster(): RosterCandidate[] {
  return NAMES.map((name, i) => {
    const t = TEMPLATES[i % TEMPLATES.length];
    const id = `C${String(i + 1).padStart(2, '0')}`;
    const skillShift = i % 3;
    const skills = [...t.skills];
    if (skillShift === 1 && !skills.includes('Redis')) skills.push('Redis');
    if (skillShift === 2 && skills.length > 3) skills.pop();
    const notice = t.notice + ((i * 7) % 3) * 15;
    const years = Math.max(1, t.years + YEAR_OFFSETS[i % YEAR_OFFSETS.length] + (i % 5 === 0 ? 1 : 0));
    return {
      id,
      fields: {
        candidate_id: id,
        name,
        role_applied: 'Senior Backend Engineer',
        years_experience: years,
        skills,
        education: t.education,
        current_role: `${t.currentRole} at ${COMPANIES[(i * 5) % COMPANIES.length]}`,
        location: LOCATIONS[i % LOCATIONS.length],
        notice_period_days: notice,
        summary: t.summary,
      },
    };
  });
}

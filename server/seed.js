import { db, tx } from './db.js';

/** Sample data (fictional people, example.com emails) so dashboards are populated on first run. */
let s = 42;
const rnd = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const ago = (d, h = 0) => new Date(Date.now() - d * 86400000 - h * 3600000).toISOString();
const ahead = (d, h = 0) => new Date(Date.now() + d * 86400000 + h * 3600000).toISOString();
const dateOnly = (iso) => iso.slice(0, 10);

const POSITIONS = [
  ['REQ-1001', 'Senior Backend Engineer', 'Engineering', 'Bengaluru', 'Arjun Mehta', 'Priya Nair', 'High', 48, -4, 'Open'],
  ['REQ-1002', 'Frontend Engineer', 'Engineering', 'Bengaluru', 'Arjun Mehta', 'Priya Nair', 'Medium', 30, 14, 'Open'],
  ['REQ-1003', 'DevOps Engineer', 'Engineering', 'Hyderabad', 'Kavita Rao', 'Rohan Kapoor', 'High', 22, 5, 'Open'],
  ['REQ-1004', 'Data Scientist', 'Data & AI', 'Pune', 'Sanjay Iyer', 'Rohan Kapoor', 'High', 60, -12, 'Open'],
  ['REQ-1005', 'ML Engineer', 'Data & AI', 'Pune', 'Sanjay Iyer', 'Priya Nair', 'Medium', 15, 30, 'Open'],
  ['REQ-1006', 'Account Executive', 'Sales', 'Mumbai', 'Neha Bansal', 'Ishita Shah', 'High', 40, 3, 'Open'],
  ['REQ-1007', 'Sales Development Rep', 'Sales', 'Delhi', 'Neha Bansal', 'Ishita Shah', 'Low', 12, 40, 'Open'],
  ['REQ-1008', 'Product Designer', 'Product & Design', 'Bengaluru', 'Meera Pillai', 'Ishita Shah', 'Medium', 35, 10, 'On Hold'],
  ['REQ-1009', 'Product Manager', 'Product & Design', 'Bengaluru', 'Meera Pillai', 'Rohan Kapoor', 'High', 25, 20, 'Open'],
  ['REQ-1010', 'Operations Analyst', 'Operations', 'Chennai', 'Vikram Desai', 'Priya Nair', 'Low', 70, -30, 'Closed'],
  ['REQ-1011', 'Customer Success Manager', 'Operations', 'Chennai', 'Vikram Desai', 'Ishita Shah', 'Medium', 18, 25, 'Open'],
];

const FIRST = ['Aarav', 'Diya', 'Kabir', 'Anaya', 'Vihaan', 'Isha', 'Rahul', 'Sneha', 'Aditya', 'Pooja', 'Karan', 'Ritika', 'Manish', 'Tanvi', 'Nikhil', 'Shreya', 'Varun', 'Anjali', 'Harsh', 'Divya', 'Siddharth', 'Nandini', 'Yash', 'Pallavi', 'Amit', 'Kriti'];
const LAST = ['Sharma', 'Verma', 'Gupta', 'Reddy', 'Singh', 'Joshi', 'Menon', 'Patel', 'Kulkarni', 'Chopra', 'Bose', 'Agarwal', 'Nambiar', 'Saxena', 'Malhotra', 'Pillai'];
const COMPANIES = ['Infosys', 'Wipro', 'Flipkart', 'Razorpay', 'Zomato', 'Freshworks', 'Swiggy', 'Paytm', 'Zoho', 'TCS', 'Cred', 'Meesho', 'PhonePe', 'Ola', 'Myntra'];
const EDU = ['B.Tech Computer Science, NIT Trichy, 2016', 'B.E. Information Technology, VIT, 2015', 'MBA, IIM Indore, 2017', 'M.Tech Data Science, IIIT Hyderabad, 2018', 'B.Com, Delhi University, 2014', 'B.Sc Statistics, Pune University, 2017', 'B.Des, NID Ahmedabad, 2016'];
const CITIES = ['Bengaluru', 'Hyderabad', 'Pune', 'Mumbai', 'Delhi', 'Chennai', 'Gurugram'];
const INTERVIEWERS = ['Arjun Mehta', 'Kavita Rao', 'Sanjay Iyer', 'Neha Bansal', 'Meera Pillai', 'Vikram Desai', 'Tarun Bhatia'];
const PATH = ['Screening', 'L1 Interview', 'L2 Interview', 'HR Round', 'Offer', 'Joined'];

export function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) n FROM positions').get().n > 0) return;
  tx(() => {
    const posIds = [];
    for (const [req, role, bu, loc, mgr, rec, pri, openedAgo, targetIn, status] of POSITIONS) {
      const opened = ago(openedAgo);
      const r = db.prepare('INSERT INTO positions(req_id,role,bu,location,hiring_manager,recruiter,priority,opening_date,target_date,status,closed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(req, role, bu, loc, mgr, rec, pri, dateOnly(opened), dateOnly(ahead(targetIn)), status, status === 'Closed' ? ago(20) : null, opened, ago(rnd() * 6));
      posIds.push([Number(r.lastInsertRowid), role, status]);
    }
    let n = 0;
    for (const [pid, role, status] of posIds) {
      const count = status === 'Closed' ? 3 : role === 'Product Designer' ? 2 : 3 + Math.floor(rnd() * 3);
      for (let k = 0; k < count; k++) {
        const first = FIRST[(n * 7 + k) % FIRST.length], last = LAST[(n * 5 + k * 3) % LAST.length]; n++;
        const name = `${first} ${last}`;
        let target = status === 'Closed' && k === 0 ? 'Joined' : pick(['Screening', 'Screening', 'L1 Interview', 'L1 Interview', 'L2 Interview', 'HR Round', 'Offer', 'Rejected', 'On Hold', 'Withdrawn']);
        const created = ago(8 + rnd() * 25);
        const cur = pick(COMPANIES);
        const prevs = [pick(COMPANIES), pick(COMPANIES)].filter((c) => c !== cur);
        const yrs = 2 + Math.floor(rnd() * 11);
        const r = db.prepare('INSERT INTO candidates(position_id,name,email,phone,current_company,previous_companies,total_experience,relevant_experience,education,location,linkedin,extraction_mode,stage,prev_stage,stage_changed_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(pid, name, `${first}.${last}${n}@example.com`.toLowerCase(), `+91 9${String(100000000 + Math.floor(rnd() * 899999999)).slice(0, 9)}`, cur, [...new Set(prevs)].join(', '), `${yrs} years`, `${Math.max(1, yrs - 2)} years`, pick(EDU), pick(CITIES), `linkedin.com/in/${first}-${last}-${n}`.toLowerCase(), 'sample', 'Screening', '', created, created, created);
        const cid = Number(r.lastInsertRowid);
        db.prepare('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)').run(cid, null, 'Screening', created);
        // walk through the pipeline to the target stage with realistic timing
        const route = ['Rejected', 'On Hold', 'Withdrawn'].includes(target) ? [...PATH.slice(0, 1 + Math.floor(rnd() * 3)), target] : PATH.slice(0, PATH.indexOf(target) + 1);
        let from = 'Screening', t = new Date(created).getTime();
        const spanEnd = Date.now() - (rnd() < 0.22 ? (5 + rnd() * 5) : rnd() * 3) * 86400000;
        const step = Math.max(3600000, (spanEnd - t) / Math.max(1, route.length - 1));
        for (let i = 1; i < route.length; i++) {
          t += step * (0.6 + rnd() * 0.5);
          const at = new Date(Math.min(t, Date.now() - 3600000)).toISOString();
          db.prepare('INSERT INTO stage_history(candidate_id,from_stage,to_stage,changed_at) VALUES(?,?,?,?)').run(cid, from, route[i], at);
          db.prepare('UPDATE candidates SET prev_stage=?, stage=?, stage_changed_at=?, updated_at=? WHERE id=?').run(from, route[i], at, at, cid);
          from = route[i];
        }
        if (from === 'Screening') { // fresh applicants: mostly recent, a few ageing
          const recent = rnd() < 0.7 ? rnd() * 2.5 : 4 + rnd() * 4;
          const created2 = ago(recent + 0.5);
          db.prepare('UPDATE candidates SET stage_changed_at=?, created_at=?, updated_at=? WHERE id=?').run(created2, created2, created2, cid);
          db.prepare('UPDATE stage_history SET changed_at=? WHERE candidate_id=?').run(created2, cid);
        }
        // interviews
        const rounds = { 'L1 Interview': ['L1 Interview'], 'L2 Interview': ['L1 Interview', 'L2 Interview'], 'HR Round': ['L1 Interview', 'L2 Interview', 'HR Round'], 'Offer': ['L1 Interview', 'L2 Interview', 'HR Round'], 'Joined': ['L1 Interview', 'L2 Interview', 'HR Round'] }[from] || [];
        rounds.forEach((rd, idx) => {
          const isCurrent = idx === rounds.length - 1 && ['L1 Interview', 'L2 Interview', 'HR Round'].includes(from);
          let when;
          if (!isCurrent) when = ago(4 + (rounds.length - idx) * 2, rnd() * 5);
          else when = rnd() < 0.4 ? ahead(rnd() * 3, rnd() * 10) : ago(rnd() * 4, rnd() * 20);
          const past = new Date(when) < new Date();
          const fb = past && (!isCurrent || rnd() < 0.4) ? 'Received' : 'Pending';
          db.prepare('INSERT INTO interviews(candidate_id,round,scheduled_at,interviewer,interviewer_email,mode,status,feedback_status,feedback_text,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
            .run(cid, rd, when, pick(INTERVIEWERS), '', pick(['Video', 'Video', 'On-site']), 'Scheduled', fb, fb === 'Received' ? 'Positive feedback. Recommended to proceed.' : '', created);
        });
      }
    }
  });
  console.log('Seeded sample positions and candidates (labelled "sample" extraction mode).');
}

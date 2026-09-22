/* ==========================================================================
   SEED DATA
   ---------------------------------------------------------------------------
   Changes from the audited version:

   • Parcels are first-class records with a lifecycle, not fields glued onto a
     compartment and deleted on unlock.
   • Every timestamp is a real ISO instant, generated relative to load time, so
     ageing, SLA countdowns and staleness all mean something.
   • Pods carry a physical layout (rows × cols) so the locker grid matches the
     actual unit instead of reflowing with the browser window.
   • Delivery agents carry a verified flag — Part 3 of the reference doc treats
     registered and unregistered agents as different trust models, and the old
     log could not tell them apart.
   • Charts read from stored daily records, generated once from a fixed seed.
     Nothing is randomised at render time, and every chart is labelled with its
     source so a demo number is never mistaken for live telemetry.
   ========================================================================== */

export const SCHEMA_VERSION = 3;

/* Deterministic generator. Charts must not change shape between renders. */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const HOUR = 3600000;
const DAY = 86400000;

/* --------------------------------------------------------------------------
   Reason codes — one canonical list, shared by the unlock form, the audit log
   and the CSV export. The old build had the form emitting RESIDENT_LOCKED_OUT
   while the seed log recorded RESIDENT_PHONE_DEAD; the vocabulary had already
   forked before launch.
   -------------------------------------------------------------------------- */
export const UNLOCK_REASONS = [
  { code: 'RESIDENT_CANNOT_OPEN', label: 'Resident can’t open it',
    note: 'Phone dead, app not working, or code not received.' },
  { code: 'WRONG_LOCKER',         label: 'Parcel is in the wrong locker',
    note: 'Courier used a different compartment than the one assigned.' },
  { code: 'SAFETY_CHECK',         label: 'Safety or security check',
    note: 'Suspected leak, smell, noise, or a security instruction.' },
  { code: 'AUTHORISED_PICKUP',    label: 'Someone else is collecting',
    note: 'Family member or household staff, authorised by the resident.' },
  { code: 'MAINTENANCE',          label: 'Maintenance or engineer access',
    note: 'Scheduled service on the lock or door.' },
  { code: 'CLEARING_OVERDUE',     label: 'Clearing an overdue parcel',
    note: 'Moving a long-uncollected parcel to the security desk.' },
];

export const REJECT_REASONS = [
  { code: 'PROOF_UNCLEAR',   label: 'Proof of residence is unclear or unreadable' },
  { code: 'PROOF_MISSING',   label: 'No proof of residence attached' },
  { code: 'FLAT_MISMATCH',   label: 'Flat number does not match our records' },
  { code: 'ALREADY_LINKED',  label: 'This flat is already linked to another account' },
  { code: 'NOT_A_RESIDENT',  label: 'Person does not live at this address' },
  { code: 'OTHER',           label: 'Other — I’ll explain below' },
];

export const DEACTIVATE_REASONS = [
  { code: 'MOVED_OUT',      label: 'Moved out' },
  { code: 'TENANCY_ENDED',  label: 'Tenancy ended' },
  { code: 'REQUESTED',      label: 'Resident asked to be removed' },
  { code: 'DUPLICATE',      label: 'Duplicate account' },
  { code: 'OTHER',          label: 'Other — I’ll explain below' },
];

/* SLA targets in hours, by severity. The old build stored the sentence
   "8 hrs remaining" and never recomputed it. */
export const SLA_HOURS = { high: 4, medium: 24, low: 72 };

export function createSeed(now = Date.now()) {
  const rnd = lcg(20260828);
  const iso = (ms) => new Date(ms).toISOString();

  /* ---- Society ---------------------------------------------------------- */
  const society = {
    id: 'SOC-GW-042',
    name: 'Greenwood Palms Heights RWA',
    address: 'Plot 14, Sector 78, Bengaluru, Karnataka 560102',
    towers: [
      { id: 'A', name: 'Tower A', alias: 'Orchid' },
      { id: 'B', name: 'Tower B', alias: 'Cedar' },
      { id: 'C', name: 'Tower C', alias: 'Pine' },
      { id: 'D', name: 'Tower D', alias: 'Maple' },
    ],
    totalFlats: 320,
    contactPerson: 'Rajeshwar Iyer',
    contactRole: 'RWA General Secretary',
    contactEmail: 'secretary@greenwoodpalms.org',
    contactPhone: '+91 98450 11928',
    onboardedAt: iso(now - 500 * DAY),
    /* Was a single free-text sentence that configured nothing. */
    policy: {
      overdueHours: 48,
      reminderAfterHours: 24,
      escalateAfterHours: 96,
      quietHoursStart: '21:30',
      quietHoursEnd: '07:30',
    },
    /* Part 6 Q3 is still open. The dashboard says so rather than presenting a
       settled commercial arrangement. */
    billing: {
      status: 'unconfirmed',
      note: 'The society billing model is not finalised. Nothing here is a commitment.',
      plan: 'Tuckit Society (3 pods)',
      contactForBilling: 'accounts@tuckit.in',
    },
  };

  /* ---- Staff / users ----------------------------------------------------
     A real signed-in identity, so the audit log can name a person. The old
     build logged the string "Security Guard" while two guards were on the
     account, which is not an audit trail. */
  const users = [
    { id: 'STF-01', name: 'Rajeshwar Iyer', title: 'RWA General Secretary',
      role: 'admin', phone: '+91 98450 11928', email: 'r.iyer@greenwoodpalms.org',
      lastActiveAt: iso(now - 2 * 60000), status: 'active' },
    { id: 'STF-02', name: 'Prakash Deshmukh', title: 'Facility Manager, CBRE',
      role: 'admin', phone: '+91 97120 44521', email: 'fm.greenwood@cbre-facility.com',
      lastActiveAt: iso(now - 18 * 60000), status: 'active' },
    { id: 'STF-03', name: 'Ramesh Bahadur', title: 'Security Supervisor, Gate 1',
      role: 'guard', phone: '+91 91022 39182', email: 'gate1.security@greenwoodpalms.org',
      lastActiveAt: iso(now - 5 * 60000), status: 'active' },
    { id: 'STF-04', name: 'Satish Kumar', title: 'Clubhouse Guard',
      role: 'guard', phone: '+91 91022 88471', email: 'clubhouse.guard@greenwoodpalms.org',
      lastActiveAt: iso(now - 64 * 60000), status: 'active' },
  ];

  /* ---- Delivery agents --------------------------------------------------
     verified = onboarded into the Tuckit agent network (Part 3). */
  const agents = [
    { id: 'AGT-01', name: 'Mohammad Arif', company: 'DTDC',            badge: 'DTDC-942',  verified: true },
    { id: 'AGT-02', name: 'Suresh Kumar',  company: 'Amazon Logistics',badge: 'AMZ-1183',  verified: true },
    { id: 'AGT-03', name: 'Vikas Yadav',   company: 'Shadowfax',       badge: 'SFX-2210',  verified: true },
    { id: 'AGT-04', name: 'Pawan Singh',   company: 'Amazon Logistics',badge: 'AMZ-0471',  verified: true },
    { id: 'AGT-05', name: 'Imran Shaikh',  company: 'BlueDart',        badge: 'BLD-3390',  verified: true },
    { id: 'AGT-06', name: 'Not identified',company: 'Unknown courier', badge: null,        verified: false },
    { id: 'AGT-07', name: 'Rakesh N.',     company: 'Zepto',           badge: null,        verified: false },
    { id: 'AGT-08', name: 'Deepa R.',      company: 'Swiggy Instamart',badge: 'SWG-8812',  verified: true },
    { id: 'AGT-09', name: 'Manoj Prasad',  company: 'Delhivery',       badge: 'DLV-5561',  verified: true },
    { id: 'AGT-10', name: 'Farhan Ali',    company: 'Blinkit',         badge: null,        verified: false },
  ];

  /* ---- Residents --------------------------------------------------------
     activeParcels is gone — it was stored, never recalculated, and told the
     directory a resident had a parcel months after it was collected. It is
     now derived from the parcel list. */
  const residentSeed = [
    ['Aarav Sharma',    'A-402',  'A', '+91 98450 22421', 'aarav.s@gmail.com',      420, 42],
    ['Pooja Hegde',     'B-1104', 'B', '+91 97110 63902', 'pooja.h@yahoo.com',      395, 29],
    ['Vikram Malhotra', 'C-201',  'C', '+91 99001 44118', 'v.malhotra@outlook.com', 423, 64],
    ['Meera Sen',       'A-103',  'A', '+91 96320 71339', 'meera.sen@gmail.com',    360, 15],
    ['Rohan Varma',     'D-804',  'D', '+91 98860 55774', 'rohan.v@gmail.com',      383, 38],
    ['Tanvi Kulkarni',  'B-602',  'B', '+91 95350 20882', 'tanvi.k@gmail.com',      330, 19],
    ['Kavita Rao',      'C-903',  'C', '+91 94480 66231', 'kavita.rao@gmail.com',   417, 53],
    ['Ananya Roy',      'A-1201', 'A', '+91 98801 34661', 'ananya.roy@gmail.com',   292, 11],
    ['Karan Mehta',     'D-302',  'D', '+91 99012 78553', 'karan.m@gmail.com',      370, 27],
    ['Sanjay Gupta',    'B-501',  'B', '+91 98191 40441', 'sanjay.g@gmail.com',     415, 46],
    ['Divya Nambiar',   'C-104',  'C', '+91 97390 11770', 'divya.n@gmail.com',      281, 8],
    ['Arjun Reddy',     'A-705',  'A', '+91 99020 90992', 'arjun.r@gmail.com',      424, 71],
    ['Nikhil Joshi',    'C-404',  'C', '+91 98330 27115', 'nikhil.j@gmail.com',     263, 14],
    ['Sneha Patil',     'C-802',  'C', '+91 96770 51883', 'sneha.p@gmail.com',      241, 22],
    ['Fatima D’Souza',  'B-207',  'B', '+91 98455 30117', 'fatima.dsouza@gmail.com',312, 33],
    ['Deepak Chawla',   'D-1002', 'D', '+91 98860 12920', 'deepak.c@gmail.com',     424, 31],
  ];

  const residents = residentSeed.map(([name, flat, tower, phone, email, joinedDaysAgo, deliveries], i) => ({
    id: `RES-${101 + i}`,
    name,
    flat,
    towerId: tower,
    phone,
    email,
    joinedAt: iso(now - joinedDaysAgo * DAY),
    status: name === 'Deepak Chawla' ? 'inactive' : 'active',
    totalDeliveries: deliveries,
    /* Reachability, so a nudge can say whether it can actually be delivered. */
    channels: { app: true, whatsapp: i % 5 !== 3, sms: true },
    ...(name === 'Deepak Chawla'
      ? { deactivatedAt: iso(now - 41 * DAY), deactivatedReason: 'MOVED_OUT', deactivatedNote: 'Handover completed with RWA office.' }
      : {}),
  }));

  const byFlat = (flat) => residents.find((r) => r.flat === flat);

  /* ---- Pods -------------------------------------------------------------
     layout describes the physical unit. lastPingAt is a real instant, so a pod
     that stops reporting goes stale on screen instead of reading "Just now"
     forever. POD-C is deliberately seeded offline: the audit found that losing
     4G — the single most likely hardware event — had no representation at all. */
  const podDefs = [
    {
      id: 'POD-A', code: 'POD-A-CLUB', name: 'Clubhouse Pod A',
      location: 'Main clubhouse lobby, near reception',
      layout: { rows: 4, cols: 5 },
      link: { type: '4G', label: '4G LTE', bars: 4 },
      power: 'mains',
      firmware: 'v4.12.8',
      installedAt: iso(now - 505 * DAY),
      lastPingAt: iso(now - 40000),
      sizes: ['S','S','M','M','L', 'S','S','M','M','L', 'S','S','M','M','L', 'S','S','M','M','XL'],
    },
    {
      id: 'POD-B', code: 'POD-B-GATE1', name: 'Gate 1 Pod B',
      location: 'Main security gate, visitor portico',
      layout: { rows: 4, cols: 4 },
      link: { type: '4G', label: '4G LTE', bars: 3 },
      power: 'mains',
      firmware: 'v4.12.8',
      installedAt: iso(now - 436 * DAY),
      lastPingAt: iso(now - 3 * 60000),
      sizes: ['S','S','M','M', 'L','S','S','M', 'M','L','S','S', 'M','M','L','XL'],
    },
    {
      id: 'POD-C', code: 'POD-C-TWR3', name: 'Tower C Lobby Pod',
      location: 'Tower C ground floor, lift lobby',
      layout: { rows: 3, cols: 4 },
      link: { type: 'wifi', label: 'Wi-Fi 5GHz', bars: 2 },
      power: 'mains',
      firmware: 'v4.12.6',
      installedAt: iso(now - 360 * DAY),
      lastPingAt: iso(now - 52 * 60000),   // stopped reporting ~52 min ago
      sizes: ['S','S','M','M', 'L','S','M','M', 'L','S','M','M'],
    },
  ];

  const pods = podDefs.map((def) => {
    const letter = def.id.split('-')[1];
    const compartments = def.sizes.map((size, i) => ({
      id: `${letter}${String(i + 1).padStart(2, '0')}`,
      size,
      row: Math.floor(i / def.layout.cols) + 1,
      col: (i % def.layout.cols) + 1,
      state: 'available',      // available | occupied | ajar | fault
      parcelId: null,
      fault: null,
    }));
    /* 30 days of stored daily records. Generated once, from a fixed seed. */
    const history = [];
    for (let d = 29; d >= 0; d--) {
      const r = rnd();
      const incident = def.id === 'POD-A' && d === 1;
      const offlineDay = def.id === 'POD-C' && d === 0;
      history.push({
        date: iso(now - d * DAY).slice(0, 10),
        drops: Math.round(14 + r * 26),
        pickups: Math.round(12 + rnd() * 25),
        uptimePct: offlineDay ? 71 : incident ? 88 : Math.round(9930 + rnd() * 70) / 100,
        incidents: incident ? 1 : 0,
      });
    }
    return { ...def, compartments, history };
  });

  const compartmentOf = (podId, compId) =>
    pods.find((p) => p.id === podId).compartments.find((c) => c.id === compId);

  /* ---- Parcels ----------------------------------------------------------
     status: in_pod | collected | force_opened | moved_to_desk
     A parcel keeps its record after the locker is opened. In the old build,
     remote unlock deleted resident, parcelId, courier and dropTime — erasing
     the chain of custody at exactly the moment it became evidence. */
  const parcels = [];
  let parcelSeq = 7600;
  const nextParcelId = () => `PKG-${++parcelSeq}`;

  function addParcel({ podId, compId, flat, agentId, hoursAgo, status = 'in_pod', collectedHoursAgo = null, ajar = false }) {
    const resident = byFlat(flat);
    const agent = agents.find((a) => a.id === agentId);
    const p = {
      id: nextParcelId(),
      podId,
      compartmentId: compId,
      residentId: resident ? resident.id : null,
      residentName: resident ? resident.name : 'Unmatched recipient',
      flat,
      courier: agent.company,
      agentId,
      agentVerified: agent.verified,
      droppedAt: iso(now - hoursAgo * HOUR),
      status,
      collectedAt: collectedHoursAgo != null ? iso(now - collectedHoursAgo * HOUR) : null,
      collectedBy: null,
      reminders: [],
      hold: null,
    };
    parcels.push(p);
    if (status === 'in_pod') {
      const comp = compartmentOf(podId, compId);
      comp.state = ajar ? 'ajar' : 'occupied';
      comp.parcelId = p.id;
    }
    return p;
  }

  /* In-pod now */
  addParcel({ podId: 'POD-A', compId: 'A02', flat: 'A-402',  agentId: 'AGT-02', hoursAgo: 7 });
  addParcel({ podId: 'POD-A', compId: 'A03', flat: 'B-1104', agentId: 'AGT-08', hoursAgo: 4 });
  const overdue1 = addParcel({ podId: 'POD-A', compId: 'A05', flat: 'C-201', agentId: 'AGT-05', hoursAgo: 59 });
  addParcel({ podId: 'POD-A', compId: 'A07', flat: 'A-103',  agentId: 'AGT-07', hoursAgo: 2 });
  addParcel({ podId: 'POD-A', compId: 'A08', flat: 'D-804',  agentId: 'AGT-09', hoursAgo: 9, ajar: true });
  addParcel({ podId: 'POD-A', compId: 'A12', flat: 'B-602',  agentId: 'AGT-01', hoursAgo: 1 });
  const overdue2 = addParcel({ podId: 'POD-A', compId: 'A14', flat: 'C-903', agentId: 'AGT-02', hoursAgo: 63 });
  addParcel({ podId: 'POD-A', compId: 'A18', flat: 'A-1201', agentId: 'AGT-03', hoursAgo: 5 });
  addParcel({ podId: 'POD-B', compId: 'B01', flat: 'D-302',  agentId: 'AGT-04', hoursAgo: 8 });
  addParcel({ podId: 'POD-B', compId: 'B03', flat: 'B-501',  agentId: 'AGT-05', hoursAgo: 10 });
  addParcel({ podId: 'POD-B', compId: 'B06', flat: 'C-104',  agentId: 'AGT-06', hoursAgo: 3 });  // unverified drop
  const overdue3 = addParcel({ podId: 'POD-B', compId: 'B09', flat: 'A-705', agentId: 'AGT-09', hoursAgo: 54 });
  addParcel({ podId: 'POD-B', compId: 'B14', flat: 'B-207',  agentId: 'AGT-01', hoursAgo: 6 });
  addParcel({ podId: 'POD-C', compId: 'C02', flat: 'C-404',  agentId: 'AGT-02', hoursAgo: 5 });
  addParcel({ podId: 'POD-C', compId: 'C07', flat: 'C-802',  agentId: 'AGT-10', hoursAgo: 2 });  // unverified drop

  /* Reminder history, so "did nudging work?" is answerable. */
  overdue1.reminders = [{ at: iso(now - 35 * HOUR), by: 'system', channel: 'app' },
                        { at: iso(now - 11 * HOUR), by: 'STF-02', channel: 'whatsapp' }];
  overdue2.reminders = [{ at: iso(now - 39 * HOUR), by: 'system', channel: 'app' }];
  overdue3.reminders = [{ at: iso(now - 30 * HOUR), by: 'system', channel: 'app' },
                        { at: iso(now - 6 * HOUR),  by: 'STF-01', channel: 'sms' }];
  /* A resident who told us they are away. The old build had no way to say this,
     so it arrived as a support ticket instead (TCK-402). */
  overdue1.hold = { until: iso(now + 2 * DAY), note: 'Travelling, returning Friday', setAt: iso(now - 20 * HOUR) };

  /* Collected history — gives the courier log and trends something real. */
  const historyDrops = [
    ['POD-A','A04','A-402','AGT-02', 30, 26], ['POD-A','A09','B-602','AGT-01', 28, 21],
    ['POD-B','B05','B-501','AGT-05', 34, 30], ['POD-C','C04','C-802','AGT-02', 33, 27],
    ['POD-A','A11','C-903','AGT-03', 50, 44], ['POD-B','B02','D-302','AGT-04', 52, 47],
    ['POD-A','A16','A-103','AGT-08', 55, 52], ['POD-C','C09','C-404','AGT-09', 58, 50],
    ['POD-B','B11','A-705','AGT-06', 74, 68], ['POD-A','A13','A-1201','AGT-02',77, 70],
  ];
  historyDrops.forEach(([podId, compId, flat, agentId, h, c]) => {
    const p = addParcel({ podId, compId, flat, agentId, hoursAgo: h, status: 'collected', collectedHoursAgo: c });
    p.collectedBy = 'resident';
  });

  /* ---- Faults ------------------------------------------------------------ */
  const a10 = compartmentOf('POD-A', 'A10');
  a10.state = 'fault';
  a10.fault = { code: 'LOCK_NOT_LATCHING', detectedAt: iso(now - 21 * HOUR),
                detail: 'Door did not latch on three consecutive close attempts.' };

  /* ---- Tickets ----------------------------------------------------------
     raisedAt and slaDueAt are instants. The old build stored the sentence
     "8 hrs remaining", which never moved. */
  const ticket = (t) => ({
    notes: [],
    assigneeId: null,
    ...t,
    slaDueAt: iso(new Date(t.raisedAt).getTime() + SLA_HOURS[t.severity] * HOUR),
  });

  const tickets = [
    ticket({
      id: 'TCK-401', type: 'hardware', typeLabel: 'Hardware',
      title: 'Locker A10 door won’t latch shut',
      podId: 'POD-A', compartmentId: 'A10',
      raisedById: 'STF-02', raisedAt: iso(now - 21 * HOUR),
      severity: 'high', status: 'in_progress',
      assigneeId: 'STF-02',
      description: 'Auto-diagnostics flagged the lock on A10 after it failed to latch three times in a row. The compartment has been taken out of service.',
      notes: [
        { at: iso(now - 20 * HOUR), byId: 'STF-02', text: 'Raised with Tuckit ops. Reference TKT-99312.' },
        { at: iso(now - 4 * HOUR),  byId: 'STF-02', text: 'Engineer visit confirmed for tomorrow 11:00.' },
      ],
    }),
    ticket({
      id: 'TCK-402', type: 'complaint', typeLabel: 'Resident',
      title: 'Resident away until Friday, asking not to be chased',
      podId: 'POD-A', compartmentId: 'A05',
      raisedById: null, raisedByResidentId: byFlat('C-201').id,
      raisedAt: iso(now - 20 * HOUR),
      severity: 'medium', status: 'open',
      description: 'Resident received an overdue-parcel reminder while travelling and asked for the reminders to pause until they return on Friday.',
      notes: [{ at: iso(now - 19 * HOUR), byId: 'STF-01', text: 'Hold applied on the parcel until Friday. Reminders paused.' }],
    }),
    ticket({
      id: 'TCK-403', type: 'agent', typeLabel: 'Delivery agent',
      title: 'Unidentified courier left two boxes on top of Pod B',
      podId: 'POD-B', compartmentId: null,
      raisedById: 'STF-03', raisedAt: iso(now - 44 * HOUR),
      severity: 'low', status: 'resolved',
      resolvedAt: iso(now - 30 * HOUR), resolvedById: 'STF-03',
      description: 'A courier arrived at 15:15 without using the Tuckit agent app and left two oversized boxes on top of the pod casing. CCTV clip saved at the gate desk.',
      notes: [{ at: iso(now - 30 * HOUR), byId: 'STF-03', text: 'Boxes moved to the guard desk and handed over. Reported to the Amazon hub supervisor.' }],
    }),
    ticket({
      id: 'TCK-404', type: 'hardware', typeLabel: 'Pod issue',
      title: 'Locker B05 will not open for a resident',
      podId: 'POD-B', compartmentId: 'B05',
      raisedById: null, raisedByResidentId: byFlat('D-302').id,
      raisedAt: iso(now - 8 * 60000),
      severity: 'high', status: 'open',
      description: 'The resident says the locker did not open after they entered their collection code. The door is closed and the parcel may still be inside.',
      notes: [],
    }),
  ];

  /* ---- Pending & rejected registrations ---------------------------------
     Rejections used to be spliced out of the array and lost. They are kept, so
     a mistake can be seen and reversed. */
  const pendingApprovals = [
    { id: 'REQ-201', name: 'Siddharth Menon', flat: 'B-803', towerId: 'B',
      phone: '+91 98119 23841', email: 'sid.menon@techcorp.io',
      requestedAt: iso(now - 11 * HOUR), proof: 'Rental agreement',
      note: 'New tenant, moved in on 20 Aug.' },
    { id: 'REQ-202', name: 'Priyanka Mukherjee', flat: 'A-304', towerId: 'A',
      phone: '+91 97410 88291', email: 'priyanka.m@gmail.com',
      requestedAt: iso(now - 7 * HOUR), proof: 'Owner registry document',
      note: 'Flat owner registering for pod access.' },
    { id: 'REQ-203', name: 'Tarun Bajaj', flat: 'D-102', towerId: 'D',
      phone: '+91 99014 55102', email: 'tbajaj@yahoo.com',
      requestedAt: iso(now - 3 * HOUR), proof: 'Move-in NOC from RWA office',
      note: 'Verified at the CBRE facility desk.' },
  ];

  /* ---- Announcements -----------------------------------------------------
     Delivery is reported as counted, not asserted. */
  const announcements = [
    { id: 'ANN-301',
      title: 'Pod A servicing on Friday, 11am to 1pm',
      body: 'The Tuckit engineer will service Locker A10 and run the quarterly check on Clubhouse Pod A this Friday between 11:00 and 13:00. Pod A won’t accept new deliveries during that window. Gate 1 Pod B is the nearest alternative.',
      audience: { type: 'all' }, audienceLabel: 'All residents',
      sentAt: iso(now - 18 * HOUR), sentById: 'STF-01',
      delivery: { targeted: 284, delivered: 279, failed: 5, opened: 231 } },
    { id: 'ANN-302',
      title: 'Please collect parcels within 48 hours',
      body: 'Lockers are shared across 320 flats. Collecting within 48 hours keeps compartments free for medicines, groceries and same-day deliveries. If you’re travelling, you can now put a parcel on hold from the Tuckit app instead of being reminded.',
      audience: { type: 'all' }, audienceLabel: 'All residents',
      sentAt: iso(now - 8 * DAY), sentById: 'STF-02',
      delivery: { targeted: 283, delivered: 281, failed: 2, opened: 244 } },
  ];

  return {
    meta: {
      schemaVersion: SCHEMA_VERSION,
      seededAt: iso(now),
      /* Surfaced in the UI wherever a number comes from here rather than from
         a pod. A demo number that isn't labelled is worse than no number. */
      dataSource: 'demo-seed',
    },
    society,
    users,
    agents,
    pods,
    residents,
    parcels,
    tickets,
    pendingApprovals,
    rejectedApprovals: [],
    announcements,
    auditLog: [],
  };
}

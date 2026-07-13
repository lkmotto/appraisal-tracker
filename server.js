const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(cors());
app.use(express.json());

const DATA_FILE = '/data/tracking.json';
const PORT = process.env.PORT || 3000;

const STAGES = [
  { id: 'received', label: 'Order Received', description: 'We received your appraisal request and are reviewing the details.' },
  { id: 'assigned', label: 'Assigned to Appraiser', description: 'A licensed appraiser has been assigned to your property.' },
  { id: 'inspection_scheduled', label: 'Inspection Scheduled', description: 'A property inspection has been scheduled.' },
  { id: 'inspection_complete', label: 'Inspection Complete', description: 'The property inspection is complete.' },
  { id: 'drafting', label: 'Report Drafting', description: 'Your appraisal report is being prepared.' },
  { id: 'qa_review', label: 'QA Review', description: 'The report is undergoing quality assurance review.' },
  { id: 'delivered', label: 'Delivered', description: 'Your appraisal report has been delivered.' },
];

function loadDB() {
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    return { records: {} };
  }
}

function saveDB(db) {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}

function genId() {
  return 'MA-' + crypto.randomBytes(3).toString('hex').toUpperCase();
}

function getCurrentStageIndex(stageId) {
  return STAGES.findIndex(s => s.id === stageId);
}

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// List all pipeline stages
app.get('/api/stages', (req, res) => {
  res.json({ stages: STAGES });
});

// Create a new tracking record
app.post('/api/track', (req, res) => {
  const { clientName, propertyAddress, email, serviceType } = req.body;
  if (!clientName || !propertyAddress) {
    return res.status(400).json({ error: 'clientName and propertyAddress are required' });
  }

  const db = loadDB();
  let id;
  do {
    id = genId();
  } while (db.records[id]);

  const now = new Date().toISOString();
  db.records[id] = {
    trackingId: id,
    clientName,
    propertyAddress,
    email: email || '',
    serviceType: serviceType || 'Residential Appraisal',
    currentStage: 'received',
    history: [{ stage: 'received', timestamp: now, notes: 'Order received via website' }],
    createdAt: now,
    updatedAt: now,
  };
  saveDB(db);

  res.status(201).json({ trackingId: id, record: db.records[id] });
});

// Get tracking record by ID
app.get('/api/track/:id', (req, res) => {
  const db = loadDB();
  const record = db.records[req.params.id];
  if (!record) {
    return res.status(404).json({ error: 'Tracking ID not found' });
  }

  const currentIdx = getCurrentStageIndex(record.currentStage);
  const timeline = STAGES.map((stage, idx) => ({
    ...stage,
    status: idx < currentIdx ? 'completed' : idx === currentIdx ? 'current' : 'pending',
    event: record.history.findLast(h => h.stage === stage.id),
  }));

  res.json({ record, timeline });
});

// Update tracking stage (internal API for automation)
app.put('/api/track/:id', (req, res) => {
  const { stage, notes } = req.body;
  if (!stage || !STAGES.find(s => s.id === stage)) {
    return res.status(400).json({ error: 'Invalid stage. Valid stages: ' + STAGES.map(s => s.id).join(', ') });
  }

  const db = loadDB();
  const record = db.records[req.params.id];
  if (!record) {
    return res.status(404).json({ error: 'Tracking ID not found' });
  }

  const now = new Date().toISOString();
  record.currentStage = stage;
  record.history.push({ stage, timestamp: now, notes: notes || '' });
  record.updatedAt = now;
  saveDB(db);

  res.json({ record });
});

app.listen(PORT, () => {
  console.log(`appraisal-tracker listening on port ${PORT}`);
});

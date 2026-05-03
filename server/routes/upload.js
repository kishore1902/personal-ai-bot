const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const memoryService = require('../services/memory');

// Configure multer for file uploads
const UPLOAD_DIR = path.join(__dirname, '..', 'data', 'uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`),
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowed = ['.txt', '.pdf', '.md', '.json', '.csv'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`File type ${ext} not supported. Allowed: ${allowed.join(', ')}`));
    }
  },
});

// POST /api/upload - Upload a file and create memories from it
router.post('/', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }

    const filePath = req.file.path;
    const ext = path.extname(req.file.originalname).toLowerCase();
    let text = '';

    if (ext === '.pdf') {
      // Dynamic import for pdf-parse
      const pdfParse = require('pdf-parse');
      const dataBuffer = fs.readFileSync(filePath);
      const pdfData = await pdfParse(dataBuffer);
      text = pdfData.text;
    } else {
      text = fs.readFileSync(filePath, 'utf8');
    }

    if (!text.trim()) {
      return res.status(400).json({ success: false, error: 'File appears to be empty' });
    }

    // Split long texts into chunks
    const chunks = splitText(text, 1000);
    const category = req.body.category || 'uploaded';
    const tags = req.body.tags ? JSON.parse(req.body.tags) : ['uploaded'];
    const memories = [];

    for (let i = 0; i < chunks.length; i++) {
      const title = chunks.length === 1
        ? req.file.originalname
        : `${req.file.originalname} (Part ${i + 1}/${chunks.length})`;

      const memory = await memoryService.createMemory({
        title,
        content: chunks[i],
        category,
        tags,
        source: 'file-upload',
      });
      memories.push(memory);
    }

    res.json({
      success: true,
      data: {
        filename: req.file.originalname,
        chunks: chunks.length,
        memories,
      },
    });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * Split text into chunks by paragraph/sentence boundaries
 */
function splitText(text, maxChunkSize) {
  const paragraphs = text.split(/\n\s*\n/);
  const chunks = [];
  let currentChunk = '';

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;

    if (currentChunk.length + trimmed.length > maxChunkSize && currentChunk.length > 0) {
      chunks.push(currentChunk.trim());
      currentChunk = trimmed;
    } else {
      currentChunk += (currentChunk ? '\n\n' : '') + trimmed;
    }
  }

  if (currentChunk.trim()) {
    chunks.push(currentChunk.trim());
  }

  return chunks.length > 0 ? chunks : [text.substring(0, maxChunkSize)];
}

module.exports = router;

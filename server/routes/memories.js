const express = require('express');
const router = express.Router();
const memoryService = require('../services/memory');

// GET /api/memories - List all memories
router.get('/', (req, res) => {
  try {
    const { category, search, limit, offset } = req.query;
    const memories = memoryService.getAllMemories({
      category,
      search,
      limit: parseInt(limit) || 100,
      offset: parseInt(offset) || 0,
    });
    res.json({ success: true, data: memories });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/memories/stats - Get memory statistics
router.get('/stats', (req, res) => {
  try {
    const stats = memoryService.getStats();
    res.json({ success: true, data: stats });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/memories/search - Semantic search
router.get('/search', async (req, res) => {
  try {
    const { q, limit } = req.query;
    if (!q) return res.status(400).json({ success: false, error: 'Query required' });
    const results = await memoryService.searchMemories(q, parseInt(limit) || 5);
    res.json({ success: true, data: results });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/memories/:id - Get single memory
router.get('/:id', (req, res) => {
  try {
    const memory = memoryService.getMemory(req.params.id);
    if (!memory) return res.status(404).json({ success: false, error: 'Memory not found' });
    res.json({ success: true, data: memory });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/memories - Create new memory
router.post('/', async (req, res) => {
  try {
    const { title, content, category, tags } = req.body;
    if (!title || !content) {
      return res.status(400).json({ success: false, error: 'Title and content required' });
    }
    const memory = await memoryService.createMemory({ title, content, category, tags });
    res.status(201).json({ success: true, data: memory });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/memories/:id - Update memory
router.put('/:id', async (req, res) => {
  try {
    const { title, content, category, tags } = req.body;
    const memory = await memoryService.updateMemory(req.params.id, { title, content, category, tags });
    if (!memory) return res.status(404).json({ success: false, error: 'Memory not found' });
    res.json({ success: true, data: memory });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/memories/:id - Delete memory
router.delete('/:id', (req, res) => {
  try {
    const deleted = memoryService.deleteMemory(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, error: 'Memory not found' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../db/setup');
const { chat, extractMemories } = require('../services/llm');
const memoryService = require('../services/memory');

// GET /api/chat/conversations - List all conversations
router.get('/conversations', (req, res) => {
  try {
    const conversations = db.prepare(`
      SELECT c.*, 
        (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as message_count
      FROM conversations c 
      ORDER BY c.updated_at DESC 
      LIMIT 50
    `).all();
    res.json({ success: true, data: conversations });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/chat/conversations/:id - Get conversation with messages
router.get('/conversations/:id', (req, res) => {
  try {
    const conversation = db.prepare('SELECT * FROM conversations WHERE id = ?').get(req.params.id);
    if (!conversation) return res.status(404).json({ success: false, error: 'Conversation not found' });

    const messages = db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC').all(req.params.id);
    messages.forEach(m => m.memory_ids = JSON.parse(m.memory_ids || '[]'));

    res.json({ success: true, data: { ...conversation, messages } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/chat - Send a message
router.post('/', async (req, res) => {
  try {
    const { message, conversationId } = req.body;
    if (!message) return res.status(400).json({ success: false, error: 'Message required' });

    // Get or create conversation
    let convId = conversationId;
    if (!convId) {
      convId = uuidv4();
      const title = message.substring(0, 100);
      db.prepare('INSERT INTO conversations (id, title) VALUES (?, ?)').run(convId, title);
    }

    // Save user message
    const userMsgId = uuidv4();
    db.prepare('INSERT INTO messages (id, conversation_id, role, content) VALUES (?, ?, ?, ?)')
      .run(userMsgId, convId, 'user', message);

    // Search for relevant memories
    let memoryContext = '';
    let usedMemoryIds = [];
    try {
      const relevantMemories = await memoryService.searchMemories(message, 5);
      if (relevantMemories.length > 0) {
        usedMemoryIds = relevantMemories.map(m => m.id);
        memoryContext = relevantMemories
          .map((m, i) => `[Memory ${i + 1}] ${m.title}: ${m.content} (Category: ${m.category}, Relevance: ${(m.score * 100).toFixed(0)}%)`)
          .join('\n');
      }
    } catch (err) {
      console.error('Memory search failed:', err.message);
    }

    // Get conversation history
    const history = db.prepare(
      'SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC'
    ).all(convId);

    // Chat with LLM
    const response = await chat(
      history.map(h => ({ role: h.role, content: h.content })),
      memoryContext
    );

    // Save assistant message
    const assistantMsgId = uuidv4();
    db.prepare('INSERT INTO messages (id, conversation_id, role, content, memory_ids) VALUES (?, ?, ?, ?, ?)')
      .run(assistantMsgId, convId, 'assistant', response.content, JSON.stringify(usedMemoryIds));

    // Update conversation timestamp
    db.prepare('UPDATE conversations SET updated_at = datetime("now") WHERE id = ?').run(convId);

    // Log usage
    db.prepare('INSERT INTO usage_stats (event_type, details) VALUES (?, ?)').run(
      'chat_message',
      JSON.stringify({ conversation_id: convId, memories_used: usedMemoryIds.length })
    );

    res.json({
      success: true,
      data: {
        conversationId: convId,
        message: {
          id: assistantMsgId,
          role: 'assistant',
          content: response.content,
          memory_ids: usedMemoryIds,
        },
        memoriesUsed: usedMemoryIds.length,
      },
    });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/chat/conversations/:id/extract-memories - Extract memories from conversation
router.post('/conversations/:id/extract-memories', async (req, res) => {
  try {
    const messages = db.prepare(
      'SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC'
    ).all(req.params.id);

    if (messages.length === 0) {
      return res.status(404).json({ success: false, error: 'No messages found' });
    }

    const conversationText = messages
      .map(m => `${m.role}: ${m.content}`)
      .join('\n');

    const extracted = await extractMemories(conversationText);

    // Save extracted memories
    const saved = [];
    for (const mem of extracted) {
      const memory = await memoryService.createMemory({
        title: mem.title,
        content: mem.content,
        category: mem.category || 'general',
        tags: mem.tags || [],
        source: 'auto-extracted',
      });
      saved.push(memory);
    }

    res.json({ success: true, data: saved });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/chat/conversations/:id - Delete conversation
router.delete('/conversations/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(req.params.id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;

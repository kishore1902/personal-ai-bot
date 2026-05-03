const db = require('../db/setup');
const { v4: uuidv4 } = require('uuid');
const { generateEmbedding, searchSimilar } = require('./embeddings');

/**
 * Create a new memory
 */
async function createMemory({ title, content, category = 'general', tags = [], source = 'manual' }) {
  const id = uuidv4();
  let embedding = null;

  try {
    const embeddingVector = await generateEmbedding(`${title}. ${content}`);
    embedding = JSON.stringify(embeddingVector);
  } catch (err) {
    console.error('Failed to generate embedding:', err.message);
  }

  const stmt = db.prepare(`
    INSERT INTO memories (id, title, content, category, tags, source, embedding, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `);

  stmt.run(id, title, content, category, JSON.stringify(tags), source, embedding);

  // Log usage
  db.prepare(`INSERT INTO usage_stats (event_type, details) VALUES (?, ?)`).run(
    'memory_created',
    JSON.stringify({ memory_id: id, source })
  );

  return getMemory(id);
}

/**
 * Get a single memory by ID
 */
function getMemory(id) {
  const memory = db.prepare('SELECT * FROM memories WHERE id = ?').get(id);
  if (memory) {
    memory.tags = JSON.parse(memory.tags || '[]');
  }
  return memory;
}

/**
 * Get all memories with optional filtering
 */
function getAllMemories({ category, search, limit = 100, offset = 0 } = {}) {
  let query = 'SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories';
  const params = [];
  const conditions = [];

  if (category && category !== 'all') {
    conditions.push('category = ?');
    params.push(category);
  }

  if (search) {
    conditions.push('(title LIKE ? OR content LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  if (conditions.length > 0) {
    query += ' WHERE ' + conditions.join(' AND ');
  }

  query += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?';
  params.push(limit, offset);

  const memories = db.prepare(query).all(...params);
  return memories.map(m => ({ ...m, tags: JSON.parse(m.tags || '[]') }));
}

/**
 * Update a memory
 */
async function updateMemory(id, { title, content, category, tags }) {
  const existing = getMemory(id);
  if (!existing) return null;

  const updatedTitle = title || existing.title;
  const updatedContent = content || existing.content;
  const updatedCategory = category || existing.category;
  const updatedTags = tags || existing.tags;

  let embedding = existing.embedding;
  if (title || content) {
    try {
      const embeddingVector = await generateEmbedding(`${updatedTitle}. ${updatedContent}`);
      embedding = JSON.stringify(embeddingVector);
    } catch (err) {
      console.error('Failed to regenerate embedding:', err.message);
    }
  }

  db.prepare(`
    UPDATE memories SET title = ?, content = ?, category = ?, tags = ?, embedding = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(updatedTitle, updatedContent, updatedCategory, JSON.stringify(updatedTags), embedding, id);

  return getMemory(id);
}

/**
 * Delete a memory
 */
function deleteMemory(id) {
  const result = db.prepare('DELETE FROM memories WHERE id = ?').run(id);
  return result.changes > 0;
}

/**
 * Semantic search for relevant memories
 */
async function searchMemories(query, topK = 5) {
  try {
    const queryEmbedding = await generateEmbedding(query);
    const allMemories = db.prepare('SELECT * FROM memories WHERE embedding IS NOT NULL').all();
    const results = searchSimilar(queryEmbedding, allMemories, topK);
    return results.map(m => ({
      ...m,
      tags: JSON.parse(m.tags || '[]'),
      embedding: undefined, // don't send embedding to client
    }));
  } catch (err) {
    console.error('Semantic search failed, falling back to text search:', err.message);
    // Fallback to text search
    return getAllMemories({ search: query, limit: topK });
  }
}

/**
 * Get memory statistics
 */
function getStats() {
  const totalMemories = db.prepare('SELECT COUNT(*) as count FROM memories').get().count;
  const categories = db.prepare('SELECT category, COUNT(*) as count FROM memories GROUP BY category').all();
  const recentMemories = db.prepare('SELECT COUNT(*) as count FROM memories WHERE created_at >= datetime("now", "-7 days")').get().count;
  const totalConversations = db.prepare('SELECT COUNT(*) as count FROM conversations').get().count;
  const totalMessages = db.prepare('SELECT COUNT(*) as count FROM messages').get().count;
  const sources = db.prepare('SELECT source, COUNT(*) as count FROM memories GROUP BY source').all();
  const recentUsage = db.prepare('SELECT event_type, COUNT(*) as count FROM usage_stats WHERE created_at >= datetime("now", "-7 days") GROUP BY event_type').all();

  return {
    totalMemories,
    categories,
    recentMemories,
    totalConversations,
    totalMessages,
    sources,
    recentUsage,
  };
}

module.exports = {
  createMemory,
  getMemory,
  getAllMemories,
  updateMemory,
  deleteMemory,
  searchMemories,
  getStats,
};

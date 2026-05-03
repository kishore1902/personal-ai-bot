const OpenAI = require('openai');

let openai = null;

function getClient() {
  if (!openai) {
    openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
  }
  return openai;
}

/**
 * Generate embedding vector for text
 */
async function generateEmbedding(text) {
  const client = getClient();

  const response = await client.embeddings.create({
    model: 'text-embedding-3-small',
    input: text.substring(0, 8000), // limit input length
  });

  return response.data[0].embedding;
}

/**
 * Calculate cosine similarity between two vectors
 */
function cosineSimilarity(a, b) {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Search for similar memories given a query embedding
 */
function searchSimilar(queryEmbedding, memories, topK = 5, threshold = 0.3) {
  const scored = memories
    .filter(m => m.embedding)
    .map(m => {
      const embedding = JSON.parse(m.embedding);
      const score = cosineSimilarity(queryEmbedding, embedding);
      return { ...m, score };
    })
    .filter(m => m.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return scored;
}

module.exports = { generateEmbedding, cosineSimilarity, searchSimilar };

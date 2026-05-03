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
 * Generate a chat completion with memory context
 */
async function chat(messages, memoryContext = '') {
  const client = getClient();

  const systemPrompt = `You are a Personal AI Assistant with persistent memory. You act as the user's "second brain" — you remember their preferences, past conversations, notes, and personal data.

${memoryContext ? `## Relevant Memories from User's Brain:
${memoryContext}

Use these memories to personalize your responses. Reference specific memories when relevant. If the user asks about something you have memories about, use that information.` : 'No relevant memories found for this query.'}

## Guidelines:
- Be warm, helpful, and personalized
- Reference stored memories naturally when relevant
- If you learn new facts about the user, mention that you'll remember them
- Be proactive in connecting different pieces of knowledge
- Keep responses concise but thorough`;

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages,
    ],
    temperature: 0.7,
    max_tokens: 1024,
  });

  return response.choices[0].message;
}

/**
 * Extract key facts from a conversation for auto-memory
 */
async function extractMemories(conversation) {
  const client = getClient();

  const response = await client.chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content: `You are a memory extraction engine. Analyze the conversation and extract key personal facts, preferences, or important information about the user that should be remembered for future interactions.

Return a JSON array of objects with this format:
[
  {
    "title": "Short descriptive title",
    "content": "The fact or information to remember",
    "category": "one of: preference, fact, goal, habit, relationship, work, health, other",
    "tags": ["relevant", "tags"]
  }
]

Only extract genuinely useful, personal information. If nothing worth remembering, return an empty array [].
Return ONLY valid JSON, no markdown formatting.`,
      },
      {
        role: 'user',
        content: `Extract memories from this conversation:\n\n${conversation}`,
      },
    ],
    temperature: 0.3,
    max_tokens: 1024,
  });

  try {
    const text = response.choices[0].message.content.trim();
    return JSON.parse(text);
  } catch (e) {
    console.error('Failed to parse memory extraction:', e);
    return [];
  }
}

module.exports = { chat, extractMemories };

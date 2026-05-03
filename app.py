"""
Personal AI Assistant - AI Brain System
Flask backend with Ollama + Google Gemini, voice support, and schedule alerts
"""

import os
import sys
import io
import json
import sqlite3
import uuid

# Fix Windows console encoding
if sys.platform == 'win32':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')
import math
import threading
from datetime import datetime
from pathlib import Path

from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS

# Optional imports
try:
    import ollama
    OLLAMA_AVAILABLE = True
except ImportError:
    OLLAMA_AVAILABLE = False

try:
    from google import genai
    GOOGLE_AVAILABLE = True
except ImportError:
    GOOGLE_AVAILABLE = False

# Gemini models available on free tier via Google AI Studio
GEMINI_MODELS = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-2.0-flash-lite',
    'gemini-1.5-flash',
]

# ===== App Setup =====
app = Flask(__name__, static_folder='public', static_url_path='')
CORS(app)

BASE_DIR = Path(__file__).parent
DATA_DIR = BASE_DIR / 'server' / 'data'
DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR = DATA_DIR / 'uploads'
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / 'brain.db'

# ===== Provider Settings =====
SETTINGS_PATH = DATA_DIR / 'settings.json'
DEFAULT_SETTINGS = {
    'provider': 'google',       # ollama | google
    'ollama_model': 'llama3:8b',
    'google_api_key': '',
    'google_model': 'gemini-2.5-flash',
}

def load_settings():
    if SETTINGS_PATH.exists():
        try:
            return {**DEFAULT_SETTINGS, **json.loads(SETTINGS_PATH.read_text())}
        except:
            pass
    return dict(DEFAULT_SETTINGS)

def save_settings(s):
    SETTINGS_PATH.write_text(json.dumps(s, indent=2))

settings = load_settings()

# ===== Database Setup =====
def get_db():
    db = sqlite3.connect(str(DB_PATH))
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA journal_mode=WAL")
    return db

def init_db():
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS memories (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            category TEXT DEFAULT 'general',
            tags TEXT DEFAULT '[]',
            source TEXT DEFAULT 'manual',
            embedding TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            title TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            memory_ids TEXT DEFAULT '[]',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS usage_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            details TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS schedules (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT DEFAULT '',
            schedule_time TEXT NOT NULL,
            repeat_type TEXT DEFAULT 'none',
            is_active INTEGER DEFAULT 1,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    db.commit()
    db.close()

init_db()

# ===== Embedding Helpers =====
def generate_embedding(text):
    """Generate embedding using the current provider."""
    provider = settings.get('provider', 'ollama')
    try:
        if provider == 'google' and GOOGLE_AVAILABLE and settings.get('google_api_key'):
            client = genai.Client(api_key=settings['google_api_key'])
            resp = client.models.embed_content(model='text-embedding-004', contents=text[:8000])
            return resp.embeddings[0].values
        elif OLLAMA_AVAILABLE:
            resp = ollama.embed(model=settings.get('ollama_model', 'llama3:8b'), input=text[:2000])
            if hasattr(resp, 'embeddings') and resp.embeddings:
                return resp.embeddings[0]
        return None
    except Exception as e:
        print(f"Embedding error ({provider}): {e}")
        return None

def cosine_similarity(a, b):
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(x * x for x in b))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)

def search_similar(query_embedding, memories, top_k=5, threshold=0.3):
    scored = []
    for m in memories:
        emb_str = m['embedding'] if isinstance(m, dict) else m[6]
        if not emb_str:
            continue
        emb = json.loads(emb_str)
        if len(emb) != len(query_embedding):
            continue
        score = cosine_similarity(query_embedding, emb)
        if score >= threshold:
            scored.append({**dict(m), 'score': score, 'embedding': None})
    scored.sort(key=lambda x: x['score'], reverse=True)
    return scored[:top_k]

# ===== LLM Helpers =====
def build_system_prompt(memory_context=''):
    if memory_context:
        mem_section = "## Things you know about the user:\n" + memory_context
    else:
        mem_section = ""

    now = datetime.now()
    date_str = now.strftime('%A, %B %d, %Y')
    time_str = now.strftime('%I:%M %p')

    return f"""You are a Personal AI Assistant with persistent memory. You act as the user's "second brain" -- you remember their preferences, past conversations, notes, and personal data.

## Current Date & Time:
Today is {date_str}. The current time is {time_str}.
IMPORTANT: Always use this date when asked about today's date, day, or time. Never guess or use your training data for date/time info.

{mem_section}

## Guidelines:
- Be warm, helpful, and personalized
- Use what you know about the user naturally in conversation
- NEVER say things like "Memory 1", "Memory 7", "according to my memories", or reference any memory system. Just use the knowledge naturally as if you already know it.
- If you learn new facts about the user, just acknowledge them naturally
- Keep responses concise but thorough
- Always use the current date/time provided above when asked"""

def chat_with_llm(messages, memory_context=''):
    """Chat using the configured LLM provider."""
    provider = settings.get('provider', 'ollama')
    sys_prompt = build_system_prompt(memory_context)

    try:
        if provider == 'google' and GOOGLE_AVAILABLE and settings.get('google_api_key'):
            client = genai.Client(api_key=settings['google_api_key'])
            contents = [{'role': 'user', 'parts': [{'text': sys_prompt + '\n\n---\nRespond to the conversation below:'}]}]
            for m in messages:
                role = 'user' if m['role'] == 'user' else 'model'
                contents.append({'role': role, 'parts': [{'text': m['content']}]})
            resp = client.models.generate_content(
                model=settings.get('google_model', 'gemini-2.0-flash'),
                contents=contents,
            )
            return resp.text

        else:  # ollama
            resp = ollama.chat(
                model=settings.get('ollama_model', 'llama3:8b'),
                messages=[{'role': 'system', 'content': sys_prompt}] + messages,
            )
            return resp.message.content

    except Exception as e:
        return f"Error from {provider}: {str(e)}"

def extract_memories_from_chat(conversation_text):
    """Extract key facts from conversation using current provider."""
    extract_prompt = 'You are a memory extraction engine. Extract key personal facts from the conversation.\nReturn ONLY a valid JSON array:\n[{"title": "Short title", "content": "The fact", "category": "preference|fact|goal|habit|work|health|other", "tags": ["tag1"]}]\nIf nothing worth remembering, return []'
    try:
        provider = settings.get('provider', 'ollama')
        if provider == 'google' and GOOGLE_AVAILABLE and settings.get('google_api_key'):
            client = genai.Client(api_key=settings['google_api_key'])
            resp = client.models.generate_content(
                model=settings.get('google_model', 'gemini-2.0-flash'),
                contents=[{'role': 'user', 'parts': [{'text': f'{extract_prompt}\n\nExtract memories:\n\n{conversation_text}'}]}],
            )
            text = resp.text.strip()
        else:
            resp = ollama.chat(
                model=settings.get('ollama_model', 'llama3:8b'),
                messages=[{'role': 'system', 'content': extract_prompt},
                          {'role': 'user', 'content': f'Extract memories:\n\n{conversation_text}'}],
            )
            text = resp.message.content.strip()
        start = text.find('[')
        end = text.rfind(']') + 1
        if start >= 0 and end > start:
            return json.loads(text[start:end])
        return []
    except Exception as e:
        print(f"Memory extraction error: {e}")
        return []

# ===== Helper =====
def row_to_dict(row):
    if row is None:
        return None
    d = dict(row)
    if 'tags' in d:
        try:
            d['tags'] = json.loads(d['tags'] or '[]')
        except:
            d['tags'] = []
    if 'memory_ids' in d:
        try:
            d['memory_ids'] = json.loads(d['memory_ids'] or '[]')
        except:
            d['memory_ids'] = []
    d.pop('embedding', None)
    return d

# ===== Auto Memory Extraction =====
def auto_extract_and_save(user_message, ai_response):
    """Automatically extract and save memories from a chat exchange (runs in background thread)."""
    try:
        print(f"[Memory] Auto-extracting from: '{user_message[:60]}...'")
        conversation_text = f"user: {user_message}\nassistant: {ai_response}"
        extracted = extract_memories_from_chat(conversation_text)
        if not extracted:
            print("[Memory] No facts extracted from this exchange")
            return

        db = get_db()
        # Get existing memory titles to avoid duplicates
        existing = db.execute('SELECT title, content FROM memories').fetchall()
        existing_set = set()
        for e in existing:
            existing_set.add(e['title'].lower().strip())
            # Also store first 80 chars of content as fingerprint
            existing_set.add(e['content'][:80].lower().strip())

        saved_count = 0
        for mem in extracted:
            title = mem.get('title', '').strip()
            content = mem.get('content', '').strip()
            if not title or not content:
                continue
            # Skip if duplicate title or very similar content
            if title.lower() in existing_set or content[:80].lower() in existing_set:
                continue

            mid = str(uuid.uuid4())
            tags = json.dumps(mem.get('tags', ['auto-extracted']))
            category = mem.get('category', 'fact')
            emb = generate_embedding(f"{title}. {content}")
            emb_str = json.dumps(emb) if emb else None
            db.execute('INSERT INTO memories (id, title, content, category, tags, source, embedding) VALUES (?,?,?,?,?,?,?)',
                       (mid, title, content, category, tags, 'auto-chat', emb_str))
            existing_set.add(title.lower())
            existing_set.add(content[:80].lower())
            saved_count += 1

        if saved_count > 0:
            db.commit()
            print(f"[Memory] Auto-extracted {saved_count} new memories from chat")
        db.close()
    except Exception as e:
        print(f"[Memory] Auto-extraction error: {e}")

# ===== Static Files =====
@app.route('/')
def index():
    return send_from_directory('public', 'index.html')

@app.route('/<path:path>')
def static_files(path):
    return send_from_directory('public', path)

# ===== Health =====
@app.route('/api/health')
def health():
    ollama_ok = False
    if OLLAMA_AVAILABLE:
        try:
            ollama.list()
            ollama_ok = True
        except:
            pass
    return jsonify({
        'status': 'ok',
        'provider': settings.get('provider', 'google'),
        'ollama': ollama_ok,
        'google': GOOGLE_AVAILABLE and bool(settings.get('google_api_key')),
        'timestamp': datetime.now().isoformat()
    })

# ===== Settings =====
@app.route('/api/settings', methods=['GET'])
def get_settings():
    safe = dict(settings)
    if safe.get('google_api_key'):
        safe['google_api_key'] = safe['google_api_key'][:8] + '...' + safe['google_api_key'][-4:]
    safe['available_providers'] = {
        'ollama': OLLAMA_AVAILABLE,
        'google': GOOGLE_AVAILABLE,
    }
    safe['gemini_models'] = GEMINI_MODELS
    return jsonify({'success': True, 'data': safe})

@app.route('/api/settings', methods=['PUT'])
def update_settings():
    global settings
    data = request.json
    for key in ['provider', 'ollama_model', 'google_api_key', 'google_model']:
        if key in data and data[key] is not None:
            settings[key] = data[key]
    save_settings(settings)
    return jsonify({'success': True, 'message': 'Settings saved'})

# ===== Schedule Routes =====
@app.route('/api/schedules', methods=['GET'])
def list_schedules():
    db = get_db()
    rows = db.execute('SELECT * FROM schedules ORDER BY schedule_time ASC').fetchall()
    db.close()
    return jsonify({'success': True, 'data': [dict(r) for r in rows]})

@app.route('/api/schedules', methods=['POST'])
def create_schedule():
    data = request.json
    sid = str(uuid.uuid4())
    db = get_db()
    db.execute('INSERT INTO schedules (id, title, description, schedule_time, repeat_type) VALUES (?,?,?,?,?)',
               (sid, data['title'], data.get('description', ''), data['schedule_time'], data.get('repeat_type', 'none')))
    db.commit()
    row = db.execute('SELECT * FROM schedules WHERE id = ?', (sid,)).fetchone()
    db.close()
    return jsonify({'success': True, 'data': dict(row)}), 201

@app.route('/api/schedules/<sid>', methods=['PUT'])
def update_schedule(sid):
    data = request.json
    db = get_db()
    db.execute('UPDATE schedules SET title=?, description=?, schedule_time=?, repeat_type=?, is_active=? WHERE id=?',
               (data.get('title'), data.get('description', ''), data.get('schedule_time'), data.get('repeat_type', 'none'), data.get('is_active', 1), sid))
    db.commit()
    row = db.execute('SELECT * FROM schedules WHERE id = ?', (sid,)).fetchone()
    db.close()
    if not row:
        return jsonify({'success': False, 'error': 'Not found'}), 404
    return jsonify({'success': True, 'data': dict(row)})

@app.route('/api/schedules/<sid>', methods=['DELETE'])
def delete_schedule(sid):
    db = get_db()
    db.execute('DELETE FROM schedules WHERE id = ?', (sid,))
    db.commit()
    db.close()
    return jsonify({'success': True})

@app.route('/api/schedules/due', methods=['GET'])
def due_schedules():
    """Get schedules that are due (past their schedule_time and still active)."""
    db = get_db()
    now = datetime.now().strftime('%Y-%m-%dT%H:%M')
    rows = db.execute('SELECT * FROM schedules WHERE schedule_time <= ? AND is_active = 1', (now,)).fetchall()
    db.close()
    return jsonify({'success': True, 'data': [dict(r) for r in rows]})

# ===== Memory Routes =====
@app.route('/api/memories', methods=['GET'])
def list_memories():
    db = get_db()
    category = request.args.get('category')
    search = request.args.get('search')
    limit = int(request.args.get('limit', 100))
    offset = int(request.args.get('offset', 0))

    query = 'SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories'
    params = []
    conditions = []

    if category and category != 'all':
        conditions.append('category = ?')
        params.append(category)
    if search:
        conditions.append('(title LIKE ? OR content LIKE ?)')
        params.extend([f'%{search}%', f'%{search}%'])

    if conditions:
        query += ' WHERE ' + ' AND '.join(conditions)
    query += ' ORDER BY updated_at DESC LIMIT ? OFFSET ?'
    params.extend([limit, offset])

    rows = db.execute(query, params).fetchall()
    db.close()
    return jsonify({'success': True, 'data': [row_to_dict(r) for r in rows]})

@app.route('/api/memories/stats')
def memory_stats():
    db = get_db()
    total = db.execute('SELECT COUNT(*) as count FROM memories').fetchone()['count']
    categories = [dict(r) for r in db.execute('SELECT category, COUNT(*) as count FROM memories GROUP BY category').fetchall()]
    recent = db.execute("SELECT COUNT(*) as count FROM memories WHERE created_at >= datetime('now', '-7 days')").fetchone()['count']
    convos = db.execute('SELECT COUNT(*) as count FROM conversations').fetchone()['count']
    msgs = db.execute('SELECT COUNT(*) as count FROM messages').fetchone()['count']
    sources = [dict(r) for r in db.execute('SELECT source, COUNT(*) as count FROM memories GROUP BY source').fetchall()]
    db.close()
    return jsonify({'success': True, 'data': {
        'totalMemories': total, 'categories': categories, 'recentMemories': recent,
        'totalConversations': convos, 'totalMessages': msgs, 'sources': sources
    }})

@app.route('/api/memories/search')
def search_memories_route():
    q = request.args.get('q', '')
    if not q:
        return jsonify({'success': False, 'error': 'Query required'}), 400
    top_k = int(request.args.get('limit', 5))

    query_emb = generate_embedding(q)
    if query_emb:
        db = get_db()
        rows = db.execute('SELECT * FROM memories WHERE embedding IS NOT NULL').fetchall()
        db.close()
        results = search_similar(query_emb, rows, top_k)
        return jsonify({'success': True, 'data': results})
    else:
        # Fallback to text search
        db = get_db()
        rows = db.execute('SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories WHERE title LIKE ? OR content LIKE ? LIMIT ?',
                          (f'%{q}%', f'%{q}%', top_k)).fetchall()
        db.close()
        return jsonify({'success': True, 'data': [row_to_dict(r) for r in rows]})

@app.route('/api/memories/<memory_id>', methods=['GET'])
def get_memory(memory_id):
    db = get_db()
    row = db.execute('SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories WHERE id = ?', (memory_id,)).fetchone()
    db.close()
    if not row:
        return jsonify({'success': False, 'error': 'Not found'}), 404
    return jsonify({'success': True, 'data': row_to_dict(row)})

@app.route('/api/memories', methods=['POST'])
def create_memory():
    data = request.json
    title = data.get('title', '').strip()
    content = data.get('content', '').strip()
    if not title or not content:
        return jsonify({'success': False, 'error': 'Title and content required'}), 400

    mid = str(uuid.uuid4())
    category = data.get('category', 'general')
    tags = json.dumps(data.get('tags', []))
    source = data.get('source', 'manual')

    emb = generate_embedding(f"{title}. {content}")
    emb_str = json.dumps(emb) if emb else None

    db = get_db()
    db.execute('INSERT INTO memories (id, title, content, category, tags, source, embedding) VALUES (?,?,?,?,?,?,?)',
               (mid, title, content, category, tags, source, emb_str))
    db.execute("INSERT INTO usage_stats (event_type, details) VALUES (?, ?)",
               ('memory_created', json.dumps({'memory_id': mid, 'source': source})))
    db.commit()
    row = db.execute('SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories WHERE id = ?', (mid,)).fetchone()
    db.close()
    return jsonify({'success': True, 'data': row_to_dict(row)}), 201

@app.route('/api/memories/<memory_id>', methods=['PUT'])
def update_memory(memory_id):
    db = get_db()
    existing = db.execute('SELECT * FROM memories WHERE id = ?', (memory_id,)).fetchone()
    if not existing:
        db.close()
        return jsonify({'success': False, 'error': 'Not found'}), 404

    data = request.json
    title = data.get('title', existing['title'])
    content = data.get('content', existing['content'])
    category = data.get('category', existing['category'])
    tags = json.dumps(data.get('tags', json.loads(existing['tags'] or '[]')))

    emb = generate_embedding(f"{title}. {content}")
    emb_str = json.dumps(emb) if emb else existing['embedding']

    db.execute("UPDATE memories SET title=?, content=?, category=?, tags=?, embedding=?, updated_at=datetime('now') WHERE id=?",
               (title, content, category, tags, emb_str, memory_id))
    db.commit()
    row = db.execute('SELECT id, title, content, category, tags, source, created_at, updated_at FROM memories WHERE id = ?', (memory_id,)).fetchone()
    db.close()
    return jsonify({'success': True, 'data': row_to_dict(row)})

@app.route('/api/memories/<memory_id>', methods=['DELETE'])
def delete_memory(memory_id):
    db = get_db()
    cursor = db.execute('DELETE FROM memories WHERE id = ?', (memory_id,))
    db.commit()
    db.close()
    if cursor.rowcount == 0:
        return jsonify({'success': False, 'error': 'Not found'}), 404
    return jsonify({'success': True})

# ===== Chat Routes =====
@app.route('/api/chat/conversations', methods=['GET'])
def list_conversations():
    db = get_db()
    rows = db.execute("""
        SELECT c.*, (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id) as message_count
        FROM conversations c ORDER BY c.updated_at DESC LIMIT 50
    """).fetchall()
    db.close()
    return jsonify({'success': True, 'data': [dict(r) for r in rows]})

@app.route('/api/chat/conversations/<conv_id>', methods=['GET'])
def get_conversation(conv_id):
    db = get_db()
    conv = db.execute('SELECT * FROM conversations WHERE id = ?', (conv_id,)).fetchone()
    if not conv:
        db.close()
        return jsonify({'success': False, 'error': 'Not found'}), 404
    messages = db.execute('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', (conv_id,)).fetchall()
    db.close()
    return jsonify({'success': True, 'data': {**dict(conv), 'messages': [row_to_dict(m) for m in messages]}})

@app.route('/api/chat', methods=['POST'])
def chat():
    data = request.json
    message = data.get('message', '').strip()
    if not message:
        return jsonify({'success': False, 'error': 'Message required'}), 400

    conv_id = data.get('conversationId')
    db = get_db()

    if not conv_id:
        conv_id = str(uuid.uuid4())
        db.execute('INSERT INTO conversations (id, title) VALUES (?, ?)', (conv_id, message[:100]))

    # Save user message
    user_msg_id = str(uuid.uuid4())
    db.execute('INSERT INTO messages (id, conversation_id, role, content) VALUES (?,?,?,?)',
               (user_msg_id, conv_id, 'user', message))
    db.commit()

    # Search relevant memories (robust: embedding + text fallback + recent memories)
    memory_context = ''
    used_memory_ids = []

    try:
        found_memories = []

        # Strategy 1: Embedding-based semantic search
        query_emb = generate_embedding(message)
        if query_emb:
            all_mems = db.execute('SELECT * FROM memories WHERE embedding IS NOT NULL').fetchall()
            semantic_results = search_similar(query_emb, all_mems, 5, 0.2)
            for m in semantic_results:
                found_memories.append(m)

        # Strategy 2: Text-based keyword search (fallback / supplement)
        words = [w for w in message.lower().split() if len(w) > 2]
        if words:
            like_clauses = ' OR '.join(['(LOWER(title) LIKE ? OR LOWER(content) LIKE ?)'] * min(len(words), 5))
            params = []
            for w in words[:5]:
                params.extend([f'%{w}%', f'%{w}%'])
            text_results = db.execute(
                f'SELECT id, title, content, category, tags, source, created_at FROM memories WHERE {like_clauses} LIMIT 5',
                params
            ).fetchall()
            existing_ids = {m['id'] for m in found_memories}
            for r in text_results:
                if r['id'] not in existing_ids:
                    found_memories.append({**dict(r), 'score': 0.5})

        # Strategy 3: Always include most recent memories (so AI knows latest facts)
        recent = db.execute(
            'SELECT id, title, content, category, tags, source, created_at FROM memories ORDER BY created_at DESC LIMIT 5'
        ).fetchall()
        existing_ids = {m['id'] for m in found_memories}
        for r in recent:
            if r['id'] not in existing_ids:
                found_memories.append({**dict(r), 'score': 0.3})

        # Build context from all found memories (deduplicated, max 10)
        if found_memories:
            used_memory_ids = [m['id'] for m in found_memories[:10]]
            memory_context = '\n'.join(
                f"- {m['title']}: {m['content']}"
                for i, m in enumerate(found_memories[:10])
            )
    except Exception as e:
        print(f"[Memory] Search error: {e}")

    # Get conversation history
    history = db.execute('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', (conv_id,)).fetchall()
    msgs = [{'role': r['role'], 'content': r['content']} for r in history]

    # Chat with LLM
    response_text = chat_with_llm(msgs, memory_context)

    # Save assistant message
    asst_msg_id = str(uuid.uuid4())
    db.execute('INSERT INTO messages (id, conversation_id, role, content, memory_ids) VALUES (?,?,?,?,?)',
               (asst_msg_id, conv_id, 'assistant', response_text, json.dumps(used_memory_ids)))
    db.execute("UPDATE conversations SET updated_at = datetime('now') WHERE id = ?", (conv_id,))
    db.execute("INSERT INTO usage_stats (event_type, details) VALUES (?, ?)",
               ('chat_message', json.dumps({'conversation_id': conv_id, 'memories_used': len(used_memory_ids)})))
    db.commit()
    db.close()

    # Auto-extract memories from this exchange in background
    user_msg = message
    ai_msg = response_text
    threading.Thread(target=auto_extract_and_save, args=(user_msg, ai_msg), daemon=True).start()

    return jsonify({'success': True, 'data': {
        'conversationId': conv_id,
        'message': {'id': asst_msg_id, 'role': 'assistant', 'content': response_text, 'memory_ids': used_memory_ids},
        'memoriesUsed': len(used_memory_ids)
    }})

@app.route('/api/chat/conversations/<conv_id>/extract-memories', methods=['POST'])
def extract_memories(conv_id):
    db = get_db()
    messages = db.execute('SELECT role, content FROM messages WHERE conversation_id = ? ORDER BY created_at ASC', (conv_id,)).fetchall()
    if not messages:
        db.close()
        return jsonify({'success': False, 'error': 'No messages'}), 404

    conv_text = '\n'.join(f"{m['role']}: {m['content']}" for m in messages)
    extracted = extract_memories_from_chat(conv_text)

    saved = []
    for mem in extracted:
        mid = str(uuid.uuid4())
        tags = json.dumps(mem.get('tags', []))
        emb = generate_embedding(f"{mem['title']}. {mem['content']}")
        emb_str = json.dumps(emb) if emb else None
        db.execute('INSERT INTO memories (id, title, content, category, tags, source, embedding) VALUES (?,?,?,?,?,?,?)',
                   (mid, mem['title'], mem['content'], mem.get('category', 'general'), tags, 'auto-extracted', emb_str))
        saved.append({'id': mid, 'title': mem['title'], 'content': mem['content']})

    db.commit()
    db.close()
    return jsonify({'success': True, 'data': saved})

@app.route('/api/chat/conversations/<conv_id>', methods=['DELETE'])
def delete_conversation(conv_id):
    db = get_db()
    db.execute('DELETE FROM messages WHERE conversation_id = ?', (conv_id,))
    db.execute('DELETE FROM conversations WHERE id = ?', (conv_id,))
    db.commit()
    db.close()
    return jsonify({'success': True})

# ===== Upload Routes =====
@app.route('/api/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({'success': False, 'error': 'No file uploaded'}), 400

    file = request.files['file']
    if not file.filename:
        return jsonify({'success': False, 'error': 'No file selected'}), 400

    ext = os.path.splitext(file.filename)[1].lower()
    allowed = {'.txt', '.pdf', '.md', '.json', '.csv'}
    if ext not in allowed:
        return jsonify({'success': False, 'error': f'File type {ext} not supported'}), 400

    filepath = UPLOAD_DIR / f"{int(datetime.now().timestamp())}-{file.filename}"
    file.save(str(filepath))

    text = ''
    if ext == '.pdf':
        try:
            import fitz
            doc = fitz.open(str(filepath))
            text = '\n'.join(page.get_text() for page in doc)
            doc.close()
        except Exception as e:
            return jsonify({'success': False, 'error': f'PDF parsing failed: {str(e)}'}), 500
    else:
        text = filepath.read_text(encoding='utf-8', errors='ignore')

    if not text.strip():
        return jsonify({'success': False, 'error': 'File is empty'}), 400

    # Split into chunks
    chunks = split_text(text, 1000)
    tags_raw = request.form.get('tags', '["uploaded"]')
    try:
        tags = json.loads(tags_raw)
    except:
        tags = ['uploaded']
    category = request.form.get('category', 'uploaded')

    db = get_db()
    memories = []
    for i, chunk in enumerate(chunks):
        mid = str(uuid.uuid4())
        title = file.filename if len(chunks) == 1 else f"{file.filename} (Part {i+1}/{len(chunks)})"
        emb = generate_embedding(f"{title}. {chunk}")
        emb_str = json.dumps(emb) if emb else None
        db.execute('INSERT INTO memories (id, title, content, category, tags, source, embedding) VALUES (?,?,?,?,?,?,?)',
                   (mid, title, chunk, category, json.dumps(tags), 'file-upload', emb_str))
        memories.append({'id': mid, 'title': title})
    db.commit()
    db.close()

    return jsonify({'success': True, 'data': {'filename': file.filename, 'chunks': len(chunks), 'memories': memories}})

def split_text(text, max_size):
    paragraphs = text.split('\n\n')
    chunks, current = [], ''
    for para in paragraphs:
        para = para.strip()
        if not para:
            continue
        if len(current) + len(para) > max_size and current:
            chunks.append(current.strip())
            current = para
        else:
            current += ('\n\n' if current else '') + para
    if current.strip():
        chunks.append(current.strip())
    return chunks if chunks else [text[:max_size]]

# ===== Run =====
if __name__ == '__main__':
    print("\n[AI Brain] System starting...")
    print(f"   Provider: {settings.get('provider', 'google')}")
    print(f"   Database: {DB_PATH}")
    print(f"   Ollama:   {'Available' if OLLAMA_AVAILABLE else 'Not installed'}")
    print(f"   Gemini:   {'Key set' if settings.get('google_api_key') else 'No key'}")
    print(f"\n   Open http://localhost:3000 in your browser\n")
    app.run(host='0.0.0.0', port=3000, debug=True)

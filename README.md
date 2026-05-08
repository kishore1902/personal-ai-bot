# 🧠 Personal AI Assistant — AI Brain System

A full-stack **Personal AI Assistant** with persistent memory, voice interaction, schedule alerts, and file-based knowledge ingestion. It acts as your "second brain" — remembering your preferences, conversations, and personal data across sessions.

![Python](https://img.shields.io/badge/Python-3.10+-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-2.x-000000?logo=flask)
![Gemini](https://img.shields.io/badge/Google%20Gemini-Supported-4285F4?logo=google)
![License](https://img.shields.io/badge/License-MIT-green)

---

## ✨ Features

- **💬 AI Chat with Memory** — Conversations are enriched with relevant memories via semantic search (embeddings) and keyword fallback.
- **🧩 Persistent Memory Bank** — Manually add, edit, search, and categorize memories. Auto-extraction saves key facts from every chat.
- **🎙️ Voice Input & Output** — Speak to your assistant and hear responses using the Web Speech API.
- **📁 File Upload & Ingestion** — Upload PDFs, TXT, Markdown, JSON, or CSV files to feed your AI brain.
- **🔔 Schedule & Alerts** — Create time-based reminders with repeat support and in-browser notifications.
- **⚙️ Multi-Provider Support** — Switch between **Google Gemini** (cloud) and **Ollama** (local) from the settings page.
- **📊 Dashboard** — At-a-glance stats on total memories, categories, conversations, and recent activity.

---

## 🗂️ Project Structure

```
personal-ai-bot/
├── app.py                  # Flask backend (main entry point)
├── package.json            # Node.js metadata (for optional Node tooling)
├── .gitignore              # Git ignore rules
├── public/                 # Frontend (served as static files)
│   ├── index.html          # Single-page app shell
│   ├── css/
│   │   └── styles.css      # UI styles (dark theme, glassmorphism)
│   └── js/
│       └── app.js          # Frontend logic (chat, memory, voice, schedules)
└── server/                 # Node.js backend (alternate implementation)
    ├── index.js            # Express server entry point
    ├── db/
    │   └── setup.js        # SQLite database setup
    ├── routes/
    │   ├── chat.js         # Chat API routes
    │   ├── memories.js     # Memory CRUD routes
    │   └── upload.js       # File upload routes
    └── services/
        ├── llm.js          # LLM integration (OpenAI)
        ├── memory.js       # Memory search & management
        └── embeddings.js   # Text embedding generation
```

---

## 🚀 Getting Started

### Prerequisites

- **Python 3.10+**
- **pip** (Python package manager)
- A **Google Gemini API key** ([get one free](https://aistudio.google.com/apikey)) **or** a running [Ollama](https://ollama.com/) instance

### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/kishore1902/personal-ai-bot.git
   cd personal-ai-bot
   ```

2. **Install Python dependencies**
   ```bash
   pip install flask flask-cors google-genai ollama PyMuPDF
   ```

3. **Create a `.env` file** in the project root
   ```env
   # (Optional) OpenAI key for the Node.js backend
   OPENAI_API_KEY=your_openai_key_here

   # Server port
   PORT=3000
   ```

   > **Note:** The Google Gemini API key is configured through the **Settings** page in the UI, not the `.env` file.

4. **Run the application**
   ```bash
   python app.py
   ```

5. **Open your browser** and navigate to:
   ```
   http://localhost:3000
   ```

---

## ⚙️ Configuration

### Switching AI Providers

Navigate to the **Settings** page in the app to:

| Provider | Setup |
|---|---|
| **Google Gemini** (recommended) | Paste your API key in the Settings page. Supports Gemini 2.5 Flash, 2.0 Flash, 1.5 Flash, and more. |
| **Ollama** (local) | Install [Ollama](https://ollama.com/), pull a model (`ollama pull llama3:8b`), and select it in Settings. |

---

## 📡 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/health` | Health check & provider status |
| `GET` | `/api/settings` | Get current settings |
| `PUT` | `/api/settings` | Update provider/model settings |
| `GET` | `/api/memories` | List all memories |
| `POST` | `/api/memories` | Create a new memory |
| `GET` | `/api/memories/search?q=` | Semantic search memories |
| `GET` | `/api/memories/stats` | Dashboard statistics |
| `POST` | `/api/chat` | Send a chat message |
| `GET` | `/api/chat/conversations` | List conversations |
| `POST` | `/api/upload` | Upload a file for ingestion |
| `GET` | `/api/schedules` | List schedules |
| `POST` | `/api/schedules` | Create a schedule |
| `GET` | `/api/schedules/due` | Get due/active alerts |

---

## 🧠 How Memory Works

1. **Manual Memories** — Add facts, preferences, or notes through the Memory Bank page.
2. **Auto-Extraction** — After every chat exchange, the AI extracts key personal facts and saves them automatically (deduplicated).
3. **Semantic Search** — When you chat, your message is embedded and matched against stored memories using cosine similarity.
4. **Keyword Fallback** — If embeddings are unavailable, text-based search ensures memories are still retrieved.
5. **Recent Context** — The 5 most recent memories are always included for continuity.

---

## 🛡️ Security Notes

- The `.env` file containing API keys is **excluded from version control** via `.gitignore`.
- Google Gemini API keys entered in the Settings page are stored locally in `server/data/settings.json`.
- The SQLite database (`server/data/brain.db`) contains all your personal data — keep it safe.

---

## 📜 License

This project is open-source and available under the [MIT License](LICENSE).

---

## 🙋 Author

**Kishore** — [GitHub](https://github.com/kishore1902)

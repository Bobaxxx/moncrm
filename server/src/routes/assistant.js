import { Router } from 'express';
import { getOffre } from '../utils/offre.js';
import { askAssistant, isAssistantConfigured, AssistantError, NOT_CONFIGURED_MESSAGE } from '../services/assistant.js';

// Assistant IA : questions en langage naturel sur les prospects de l'espace courant (lecture seule)

const router = Router();

// GET /api/assistant/status
router.get('/status', (req, res) => {
  res.json({ configured: isAssistantConfigured(), message: isAssistantConfigured() ? null : NOT_CONFIGURED_MESSAGE });
});

// POST /api/assistant/chat - { messages: [{ role, content }] } -> { reply }
router.post('/chat', async (req, res) => {
  const messages = (Array.isArray(req.body?.messages) ? req.body.messages : [])
    .filter(m => m && typeof m.content === 'string' && m.content.trim() && ['user', 'assistant'].includes(m.role));
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Question manquante' });
  }
  try {
    res.json(await askAssistant(messages, getOffre(req)));
  } catch (err) {
    if (err instanceof AssistantError) return res.status(502).json({ error: err.message });
    console.error('Assistant error:', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;

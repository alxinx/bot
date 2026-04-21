require('dotenv').config();

const config = {
  whatsapp: {
    phoneId: process.env.WHATSAPP_PHONE_ID,
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN,
    verifyToken: process.env.VERIFY_TOKEN,
    apiUrl: `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_ID}`,
  },
  supabase: {
    url: process.env.SUPABASE_URL,
    apiKey: process.env.SUPABASE_API_KEY,
  },
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    classifyModel: 'gpt-4o-mini',
    visionModel: 'gpt-4o-mini',
    ordersModel: 'gpt-4o-mini',
    whisperModel: 'whisper-1',
  },
  gemini: {
    apiKey: process.env.GOOGLE_GEMINI_API_KEY,
    model: 'gemini-2.0-flash',
  },
  sheets: {
    id: process.env.GOOGLE_SHEETS_ID,
    serviceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    privateKey: process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
  },
  email: {
    user: process.env.GMAIL_USER,
    clientId: process.env.GMAIL_CLIENT_ID,
    clientSecret: process.env.GMAIL_CLIENT_SECRET,
    refreshToken: process.env.GMAIL_REFRESH_TOKEN,
    admin: process.env.GMAIL_ADMIN || process.env.GMAIL_USER,
  },
  app: {
    port: parseInt(process.env.PORT || '3000'),
    env: process.env.NODE_ENV || 'development',
  },
  memory: {
    maxMessages: 10,
  },
  timeouts: {
    openai: 30000,
    gemini: 45000,
    whatsapp: 15000,
  },
};

function validate() {
  const required = [
    ['whatsapp.phoneId', config.whatsapp.phoneId],
    ['whatsapp.accessToken', config.whatsapp.accessToken],
    ['whatsapp.verifyToken', config.whatsapp.verifyToken],
    ['supabase.url', config.supabase.url],
    ['supabase.apiKey', config.supabase.apiKey],
    ['openai.apiKey', config.openai.apiKey],
    ['gemini.apiKey', config.gemini.apiKey],
  ];

  const missing = required.filter(([, val]) => !val).map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`Variables de entorno faltantes: ${missing.join(', ')}`);
  }
}

module.exports = { config, validate };

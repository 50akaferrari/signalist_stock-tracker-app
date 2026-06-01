import { Inngest } from "inngest";

export const inngest = new Inngest({
    id: 'signalist',
    ai: { gemini: { apiKey: process.env.GEMINI_API_KEY! } },
    isDev: process.env.NODE_ENV === 'development' || process.env.INNGEST_DEV === '1',
});

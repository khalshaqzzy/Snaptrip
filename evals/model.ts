// Asks Gemini outside of the app: it plays the traveler when Koper asks something.
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { GoogleAuth } = require('google-auth-library');
let client: any;

export async function askModel(system: string, text: string): Promise<any> {
  client ??= await new GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  }).getClient();
  const { token } = await client.getAccessToken();
  const location = process.env.GOOGLE_CLOUD_LOCATION || 'global';
  const host =
    location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
  const model = process.env.VERTEX_MODEL || 'gemini-3.8-flash';
  for (let attempt = 0; ; attempt++) {
    const answer = await fetch(
      `https://${host}/v1/projects/${process.env.GOOGLE_CLOUD_PROJECT}/locations/${location}/publishers/google/models/${model}:generateContent`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 3000,
            responseMimeType: 'application/json',
            thinkingConfig: { thinkingLevel: 'LOW' },
          },
        }),
      },
    );
    if (answer.ok) {
      const body: any = await answer.json();
      const said = (body.candidates?.[0]?.content?.parts ?? [])
        .filter((p: any) => p.text && !p.thought)
        .map((p: any) => p.text)
        .join('');
      return JSON.parse(said);
    }
    if (attempt === 4) throw new Error(`The traveler has no answer: ${answer.status}`);
    await new Promise((done) => setTimeout(done, 3000 * 2 ** attempt));
  }
}
